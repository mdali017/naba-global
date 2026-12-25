import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { today } from "../../lib/dates.js";
import { prisma } from "../../lib/prisma.js";
import { atOnce, hasNoGaps, tally } from "../../testing/at-once.js";
import { createFactory, type Factory } from "../../testing/factory.js";

// The usual test database does one thing at a time. See TEST_DATABASE_URL in global-setup.ts.
describe.skipIf(inject("connections") === 1)("buying and making by many people at the same moment", () => {
  let f: Factory;
  let cash: string;
  beforeAll(async () => {
    f = await createFactory("Purchase at once");
    cash = (await f.ok(f.admin.get("/money-accounts")))[0].id;
  }, 60_000);

  afterAll(async () => {
    await f.expectBooksToAgree();
    const rows = await prisma.journalEntry.findMany({
      where: { companyId: f.companyId },
      select: { number: true },
    });
    expect(hasNoGaps(rows.map((row) => row.number))).toBe(true);
  });

  /** Goods that arrived but are not confirmed yet. */
  async function arrived(order: { id: string; lines: { id: string }[] }, accepted: string) {
    const id = randomUUID();
    const lines = [{ orderLineId: order.lines[0]!.id, accepted }];
    await f.ok(f.store.post("/goods-receipts", { id, orderId: order.id, date: today(), lines }));
    return id;
  }
  async function newPayment(supplierId: string, amount: string) {
    const id = randomUUID();
    const body = { id, supplierId, date: today(), amount, method: "CASH", accountId: cash };
    await f.ok(f.accounts.post("/supplier-payments", body));
    return id;
  }
  /** One unit bought for 100 and billed. */
  async function billed(supplierId: string) {
    const receiptId = await f.buy(await f.item(), "1", "100", supplierId);
    return f.bill(supplierId, [receiptId], "100");
  }

  it("starts the books of a new company, whoever posts first", async () => {
    const items: Awaited<ReturnType<Factory["item"]>>[] = [];
    const ids: string[] = [];
    while (ids.length < 12) {
      const item = await f.item();
      const order = await f.approvedOrder(await f.supplier(), [f.lineOf(item, "5", "3")]);
      items.push(item);
      ids.push(await arrived(order, "5"));
    }
    // Nothing was posted before: no place for the stock, no accounts, no numbers.
    const where = { companyId: f.companyId };
    expect(await prisma.location.count({ where })).toBe(0);
    const answers = await atOnce(12, (index) => f.store.post(`/goods-receipts/${ids[index]}/post`));
    expect(tally(answers)).toEqual({ ok: 12 });
    expect(await prisma.location.count({ where })).toBe(1);
    for (const item of items) expect(await f.stockOf(item.id)).toEqual(["5.0000", "15.00"]);
  }, 60_000);

  it("receives no more than was ordered", async () => {
    const item = await f.item();
    const order = await f.approvedOrder(await f.supplier(), [f.lineOf(item, "50", "3")]);
    const ids: string[] = [];
    while (ids.length < 8) ids.push(await arrived(order, "10"));
    const answers = await atOnce(8, (index) => f.store.post(`/goods-receipts/${ids[index]}/post`));
    expect(tally(answers).ok).toBe(5);
    expect(await f.stockOf(item.id)).toEqual(["50.0000", "150.00"]);
  }, 60_000);

  it("counts a receipt once, however often it is confirmed", async () => {
    const item = await f.item();
    const order = await f.approvedOrder(await f.supplier(), [f.lineOf(item, "10", "3")]);
    const id = await arrived(order, "10");
    const answers = await atOnce(12, () => f.store.post(`/goods-receipts/${id}/post`));
    expect(tally(answers)).toEqual({ ok: 1, WRONG_STATUS: 11 });
    expect(await f.stockOf(item.id)).toEqual(["10.0000", "30.00"]);
  });

  it("takes the invoice number of a supplier once", async () => {
    const supplierId = await f.supplier();
    const receipts: string[] = [];
    while (receipts.length < 5) receipts.push(await f.buy(await f.item(), "1", "10", supplierId));
    const answers = await atOnce(5, (index) =>
      f.accounts.post(
        "/supplier-bills",
        f.billBody(supplierId, [receipts[index]!], "10", { invoiceNumber: "SAME" }),
      ),
    );
    expect(tally(answers).ok).toBe(1);
  }, 60_000);

  it("pays a bill once, and keeps the rest as an advance", async () => {
    const supplierId = await f.supplier();
    const billId = await billed(supplierId);
    const ids: string[] = [];
    while (ids.length < 3) ids.push(await newPayment(supplierId, "100"));
    const answers = await atOnce(3, (index) =>
      f.accounts.post(`/supplier-payments/${ids[index]}/post`, {}),
    );
    expect(tally(answers)).toEqual({ ok: 3 });
    expect(await f.ok(f.admin.get(`/supplier-bills/${billId}`))).toMatchObject({
      paid: "100.00",
      open: "0.00",
    });
    expect(await f.owed(supplierId)).toBe("-200.00");
  }, 60_000);

  it("never leaves a payment on a bill that was reversed at the same moment", async () => {
    for (let round = 0; round < 5; round += 1) {
      const supplierId = await f.supplier();
      const billId = await billed(supplierId);
      const payment = await newPayment(supplierId, "100");
      const [paid] = await Promise.all([
        f.accounts.post(`/supplier-payments/${payment}/post`, {}),
        f.admin.post(`/supplier-bills/${billId}/reverse`, { reason: "At the same time" }),
      ]);
      expect(paid.status).toBeLessThan(300);
      const { status } = await prisma.supplierBill.findUniqueOrThrow({ where: { id: billId } });
      const settled = await prisma.supplierAllocation.count({ where: { billId } });
      expect([status, settled]).toEqual(status === "REVERSED" ? ["REVERSED", 0] : ["POSTED", 1]);
    }
  }, 60_000);

  it("makes no more than the buckets allow", async () => {
    const [resin, bucket, coat] = [await f.item(), await f.item("PACKAGING"), await f.item("FINISHED_GOOD")];
    await f.buy(resin, "1000", "2");
    await f.buy(bucket, "35", "30");
    const use = (item: typeof resin, quantity: string) => ({
      itemId: item.id,
      unitId: item.unitId,
      quantity,
    });
    const ids: string[] = [];
    while (ids.length < 12) {
      const id = randomUUID();
      const lines = [use(resin, "20"), use(bucket, "10")];
      // Half of them name the same goods the other way round.
      if (ids.length % 2) lines.reverse();
      const body = { id, date: today(), outputItemId: coat.id, goodQuantity: "10", lines };
      await f.ok(f.store.post("/production", body));
      await f.ok(f.store.post(`/production/${id}/submit`));
      ids.push(id);
    }
    const answers = await atOnce(12, (index) => f.admin.post(`/production/${ids[index]}/approve`));
    expect(tally(answers)).toEqual({ ok: 3, INSUFFICIENT_STOCK: 9 });
    expect(await f.stockOf(bucket.id)).toEqual(["5.0000", "150.00"]);
    expect(await f.stockOf(resin.id)).toEqual(["940.0000", "1880.00"]);
    // 60 kg at 2 and 30 buckets at 30.
    expect(await f.stockOf(coat.id)).toEqual(["30.0000", "1020.00"]);
  }, 60_000);
});

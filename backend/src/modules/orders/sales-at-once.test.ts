import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { today } from "../../lib/dates.js";
import { prisma } from "../../lib/prisma.js";
import { atOnce, hasNoGaps, tally } from "../../testing/at-once.js";
import { createMarket, type Market } from "../../testing/market.js";

// The usual test database does one thing at a time. See TEST_DATABASE_URL in global-setup.ts.
describe.skipIf(inject("connections") === 1)("sales by many people at the same moment", () => {
  let m: Market;
  beforeAll(async () => {
    m = await createMarket("Sales at once");
  }, 60_000);

  afterAll(async () => {
    await m.expectBooksToAgree();
    const { items, books } = await m.expectDuesToAgree();
    expect(items).toEqual(books);
    const where = { companyId: m.companyId };
    for (const rows of [
      await prisma.invoice.findMany({ where, select: { number: true } }),
      await prisma.journalEntry.findMany({ where, select: { number: true } }),
    ]) {
      expect(hasNoGaps(rows.map((row) => row.number))).toBe(true);
    }
  });

  /** Several of the same, made one after the other. */
  const make = async (count: number, one: () => Promise<string>) => {
    const ids: string[] = [];
    while (ids.length < count) ids.push(await one());
    return ids;
  };
  const invoicesOf = (orderId: string) =>
    prisma.invoice.count({ where: { companyId: m.companyId, orderId } });
  const newPayment = async (dealerId: string, amount: string) => {
    const { id } = await m.ok(m.accounts.post("/payments", m.paymentBody(dealerId, amount)));
    return id as string;
  };

  it("never reserves more than there is", async () => {
    const item = await m.goods("100", { stock: "50" });
    // More people than the app has connections to the database.
    const ids = await make(15, async () => m.pendingOrder(await m.dealer(), [m.sell(item, "10")]));
    const answers = await atOnce(15, (index) => m.admin.post(`/orders/${ids[index]}/approve`));
    expect(tally(answers)).toEqual({ ok: 5, INSUFFICIENT_STOCK: 10 });
    expect(await m.reserved(item.id)).toBe("50");
  }, 60_000);

  it("never goes over the credit limit of a dealer", async () => {
    const item = await m.goods("100");
    const dealerId = await m.dealer({ creditMode: "LIMITED", creditLimit: "3000" });
    const ids = await make(8, () => m.pendingOrder(dealerId, [m.sell(item, "10")]));
    const answers = await atOnce(8, (index) => m.admin.post(`/orders/${ids[index]}/approve`));
    expect(tally(answers)).toEqual({ ok: 3, CREDIT_BLOCKED: 5 });
    expect(await m.reserved(item.id)).toBe("30");
  }, 60_000);

  it("lets orders with the same goods in another order go through", async () => {
    const [one, two] = [await m.goods("100"), await m.goods("100")];
    let turn = 0;
    const ids = await make(12, async () => {
      const lines = [m.sell(one, "1"), m.sell(two, "1")];
      return m.pendingOrder(await m.dealer(), turn++ % 2 ? lines : lines.reverse());
    });
    const answers = await atOnce(12, (index) => m.admin.post(`/orders/${ids[index]}/approve`));
    expect(tally(answers)).toEqual({ ok: 12 });
    expect([await m.reserved(one.id), await m.reserved(two.id)]).toEqual(["12", "12"]);
  }, 60_000);

  it("saves an order that is sent again and again only once", async () => {
    const item = await m.goods("100");
    const dealerId = await m.dealer();
    const body = m.orderBody(dealerId, [m.sell(item, "1")]);
    const answers = await atOnce(12, () => m.admin.post("/orders", body));
    expect(tally(answers)).toEqual({ ok: 12 });
    expect(new Set(answers.map((res) => res.body.data.number)).size).toBe(1);
    expect(await prisma.salesOrder.count({ where: { dealerId } })).toBe(1);
  });

  it("delivers no more than was ordered, with one invoice for each delivery", async () => {
    const item = await m.goods("100");
    const dealerId = await m.dealer();
    const order = await m.order(dealerId, [m.sell(item, "50")]);
    const ids = await make(8, async () => {
      const { id } = await m.ok(m.store.post("/deliveries", m.deliveryBody(order, ["10"])));
      return id;
    });
    const answers = await atOnce(8, (index) => m.store.post(`/deliveries/${ids[index]}/post`));
    const { ok, ...refused } = tally(answers);
    // The last ones find an order that is delivered already.
    expect([ok, refused]).toEqual([5, { WRONG_STATUS: 3 }]);
    expect(await invoicesOf(order.id)).toBe(5);
    expect(await m.balance(dealerId)).toBe("5000.00");
    expect(await m.reserved(item.id)).toBe("0");
    expect((await m.stockOf(item.id))[0]).toBe("950.0000");
  }, 60_000);

  it("makes one invoice when a delivery is confirmed by everyone", async () => {
    const item = await m.goods("100");
    const dealerId = await m.dealer();
    const order = await m.order(dealerId, [m.sell(item, "10")]);
    const { id } = await m.ok(m.store.post("/deliveries", m.deliveryBody(order, ["10"])));
    const answers = await atOnce(12, () => m.store.post(`/deliveries/${id}/post`));
    expect(tally(answers)).toEqual({ ok: 1, WRONG_STATUS: 11 });
    expect(await invoicesOf(order.id)).toBe(1);
    expect(await m.balance(dealerId)).toBe("1000.00");
  });

  it("either delivers an order or cancels it", async () => {
    const item = await m.goods("100");
    for (let round = 0; round < 5; round += 1) {
      const order = await m.order(await m.dealer(), [m.sell(item, "10")]);
      const body = m.deliveryBody(order, ["10"]);
      const [made] = await Promise.all([
        m.store.post("/deliveries", body),
        m.admin.post(`/orders/${order.id}/cancel`, { reason: "At the same time" }),
      ]);
      const { status } = await m.ok(m.admin.get(`/orders/${order.id}`));
      expect(status).toBe(made.status < 300 ? "APPROVED" : "CANCELLED");
      if (made.status < 300) await m.ok(m.store.post(`/deliveries/${body.id}/post`));
      expect(await m.reserved(item.id)).toBe("0");
    }
  }, 60_000);

  it("pays an invoice once, and keeps the rest as an advance that is given back once", async () => {
    const item = await m.goods("100");
    const dealerId = await m.dealer();
    await m.invoice(dealerId, [m.sell(item, "10")]);
    const ids = await make(5, () => newPayment(dealerId, "1000"));
    const paid = await atOnce(5, (index) => m.accounts.post(`/payments/${ids[index]}/post`, {}));
    expect(tally(paid)).toEqual({ ok: 5 });
    expect(await m.receivable(dealerId)).toMatchObject({ due: "0.00", advance: "4000.00" });

    const refunds = await make(3, async () => {
      const body = { ...m.paymentBody(dealerId, "3000"), reason: "Asked for it" };
      return (await m.ok(m.accounts.post("/refunds", body))).id;
    });
    const back = await atOnce(3, (index) => m.accounts.post(`/refunds/${refunds[index]}/post`));
    expect(tally(back).ok).toBe(1);
    expect(await m.receivable(dealerId)).toMatchObject({ due: "0.00", advance: "1000.00" });
  }, 60_000);

  it("counts one payment once, however often it is confirmed", async () => {
    const dealerId = await m.dealer();
    const id = await newPayment(dealerId, "500");
    const answers = await atOnce(12, () => m.accounts.post(`/payments/${id}/post`, {}));
    expect(tally(answers)).toEqual({ ok: 1, WRONG_STATUS: 11 });
    expect(await m.balance(dealerId)).toBe("-500.00");
  });

  it("clears a cheque or lets it bounce, never both", async () => {
    for (let round = 0; round < 5; round += 1) {
      const dealerId = await m.dealer();
      const cheque = m.paymentBody(dealerId, "250", { method: "CHEQUE", accountId: m.bank, reference: "C-1" });
      await m.ok(m.accounts.post("/payments", cheque));
      await m.ok(m.accounts.post(`/payments/${cheque.id}/post`));
      // Accounts may not undo a cleared cheque, so only the first of the two can count.
      const answers = await Promise.all([
        m.accounts.post(`/payments/${cheque.id}/clear`, { date: today() }),
        m.accounts.post(`/payments/${cheque.id}/bounce`, { reason: "No money" }),
      ]);
      expect(tally(answers).ok).toBe(1);
      const { status } = await m.ok(m.accounts.get(`/payments/${cheque.id}`));
      expect(await m.balance(dealerId)).toBe(status === "POSTED" ? "-250.00" : "0.00");
    }
  }, 60_000);

  it("uses an advance that is reversed at the same moment only while it is there", async () => {
    const item = await m.goods("100");
    for (let round = 0; round < 5; round += 1) {
      const dealerId = await m.dealer();
      const payment = await m.pay(dealerId, "600");
      const order = await m.order(dealerId, [m.sell(item, "10")]);
      const { id } = await m.ok(m.store.post("/deliveries", m.deliveryBody(order, ["10"])));
      const answers = await Promise.all([
        m.store.post(`/deliveries/${id}/post`),
        m.admin.post(`/payments/${payment}/reverse`, { reason: "At the same time" }),
      ]);
      expect(tally(answers)).toEqual({ ok: 2 });
      expect(await m.receivable(dealerId)).toMatchObject({ due: "1000.00", advance: "0.00" });
    }
  }, 60_000);

  it("takes back no more than was sold", async () => {
    const item = await m.goods("100");
    const invoice = await m.invoice(await m.dealer(), [m.sell(item, "10")]);
    const ids = await make(4, async () => {
      const id = randomUUID();
      const lines = [{ invoiceLineId: invoice.lines[0].id, good: "4" }];
      const body = { id, invoiceId: invoice.id, date: today(), reason: "Test", lines };
      await m.ok(m.admin.post("/sales-returns", body));
      await m.ok(m.admin.post(`/sales-returns/${id}/submit`));
      return id;
    });
    const answers = await atOnce(4, (index) => m.admin.post(`/sales-returns/${ids[index]}/approve`));
    expect(tally(answers).ok).toBe(2);
    expect((await m.stockOf(item.id))[0]).toBe("998.0000");
  }, 60_000);

  it("works a commission out once", async () => {
    await m.settings({ commissionEnabled: true });
    const item = await m.goods("100");
    const dealerId = await m.dealer();
    await m.invoice(dealerId, [m.sell(item, "10")]);
    const rule = { name: "5%", dealerId, period: "INVOICE", basis: "NET_SALES", kind: "PERCENT", value: "5" };
    await m.ok(m.admin.post("/pricing/commission-rules", { ...rule, startsOn: today() }));
    const answers = await atOnce(5, () => m.admin.post("/commissions/work-out"));
    expect(tally(answers)).toEqual({ ok: 5 });
    expect(await prisma.commission.count({ where: { dealerId } })).toBe(1);
  }, 60_000);

  it("keeps going when buying, selling, returning and collecting meet on the same goods", async () => {
    const [one, two] = [await m.goods("100"), await m.goods("80")];
    const dealers = await make(3, () => m.dealer());
    const supplierId = await m.supplier();
    const seller = async (dealerId: string, turn: number) => {
      const lines = [m.sell(one, "3"), m.sell(two, "2")];
      for (let round = 0; round < 4; round += 1) {
        const invoice = await m.invoice(dealerId, turn % 2 ? lines : [...lines].reverse());
        await m.pay(dealerId, "333.33");
        await m.sendBack(invoice, [{ good: "1" }]);
      }
    };
    const buyer = async () => {
      for (let round = 0; round < 6; round += 1) {
        const id = await m.buy(round % 2 ? one : two, "7", "61.37", supplierId);
        await m.bill(supplierId, [id], "429.59");
      }
    };
    await Promise.all([...dealers, ...dealers].map(seller).concat(buyer(), buyer()));
    // 24 sales of 3 or 2, and of each the first line came back once.
    const [first] = await m.stockOf(one.id);
    const [second] = await m.stockOf(two.id);
    expect([first, second]).toEqual(["982.0000", "1006.0000"]);
    const wanted = 24 * 460 - 12 * 100 - 12 * 80 - 24 * 333.33;
    const owed = await atOnce(3, async (index) => Number(await m.balance(dealers[index]!)));
    expect(owed.reduce((sum, amount) => sum + amount, 0)).toBeCloseTo(wanted, 2);
  }, 120_000);
});

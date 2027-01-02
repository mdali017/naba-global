import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, today } from "../../lib/dates.js";
import { prisma } from "../../lib/prisma.js";
import { createFactory, type Factory } from "../../testing/factory.js";
import { makeSheet, readRows } from "../../testing/sheets.js";

let f: Factory;
beforeAll(async () => {
  f = await createFactory("Inventory");
});
afterAll(() => f.expectBooksToAgree());

const codeOf = (res: { body: { error?: { code: string } } }) => res.body.error?.code;
type Line = { itemId: string; quantity: string; unitCost?: string };

const draft = async (type: string, lines: Line[], date = today(), client = f.admin) => {
  const id = randomUUID();
  const body = { id, type, date, reason: "Monthly count", lines };
  const res = await client.post("/inventory/adjustments", body);
  return { id, res };
};
const approve = async (id: string) => {
  await f.ok(f.admin.post(`/inventory/adjustments/${id}/submit`));
  return f.admin.post(`/inventory/adjustments/${id}/approve`);
};
const adjust = async (type: string, lines: Line[], date?: string) => {
  const { id, res } = await draft(type, lines, date);
  await f.ok(res as never);
  await f.ok((await approve(id)) as never);
  return id;
};

describe("weighted average", () => {
  it("follows the SRD: 50 at 20 and 50 at 24 give 22, issuing 30 costs 660 and leaves 70", async () => {
    const item = await f.item();
    await f.buy(item, "50", "20");
    await f.buy(item, "50", "24");
    const list = await f.ok(f.admin.get(`/inventory?search=${item.sku}`) as never);
    expect(list[0]).toMatchObject({ quantity: "100.0000", value: "2200.00", averageCost: "22.000000" });

    const id = await adjust("WRITE_OFF", [{ itemId: item.id, quantity: "30" }]);
    expect((await f.ok(f.admin.get(`/inventory/adjustments/${id}`) as never)).value).toBe("-660.00");
    expect(await f.stockOf(item.id)).toEqual(["70.0000", "1540.00"]);
  });
});

describe("opening stock", () => {
  it("is entered once per item with its cost, by someone who may see costs", async () => {
    const item = await f.item("FINISHED_GOOD");
    const line = { itemId: item.id, quantity: "20", unitCost: "850.50" };
    expect((await draft("OPENING", [line], today(), f.store)).res.status).toBe(403);
    expect((await draft("OPENING", [{ itemId: item.id, quantity: "20" }])).res.status).toBe(422);
    const first = await adjust("OPENING", [line], addDays(today(), -10));
    expect(await f.stockOf(item.id)).toEqual(["20.0000", "17010.00"]);
    expect(Number(await f.balanceOf("openingBalances"))).toBeLessThan(0);

    const second = await draft("OPENING", [line]);
    expect(codeOf(await approve(second.id))).toBe("OPENING_EXISTS");
    const reason = { reason: "Counted wrong" };
    await f.ok(f.admin.post(`/inventory/adjustments/${first}/reverse`, reason));
    await f.ok(f.admin.post(`/inventory/adjustments/${second.id}/approve`));
    expect(await f.stockOf(item.id)).toEqual(["20.0000", "17010.00"]);
  });

  it("comes from Excel, and the same file twice adds nothing", async () => {
    const [a, b, c] = [await f.item(), await f.item(), await f.item()];
    await adjust("OPENING", [{ itemId: c.id, quantity: "1", unitCost: "1" }]);
    const file = await makeSheet([
      ["SKU", "Quantity", "Unit cost", "Date"],
      [a.sku, 100, 12.5, new Date(`${addDays(today(), -5)}T00:00:00Z`)],
      [b.sku.toUpperCase(), 4, 10, ""],
      [c.sku, 5, 5, ""],
      ["NO-SUCH-SKU", 5, 5, ""],
      [randomUUID(), "many", 5, ""],
    ]);
    const send = async (path: string) =>
      f.ok(f.admin.upload("post", `/inventory/import${path}`, file, "application/octet-stream") as never);
    const preview = await send("/preview");
    expect(preview.rows.map((row: { status: string }) => row.status)).toEqual([
      "new",
      "new",
      "exists",
      "invalid",
      "invalid",
    ]);
    expect(preview.rows[3].errors).toEqual([{ column: "sku", problem: "unknown" }]);
    expect(await send("")).toEqual({ added: 2, skipped: 1, invalid: 2 });
    expect(await f.stockOf(a.id)).toEqual(["100.0000", "1250.00"]);
    expect(await f.stockOf(b.id)).toEqual(["4.0000", "40.00"]);
    expect(await send("")).toEqual({ added: 0, skipped: 3, invalid: 2 });
    expect(await f.stockOf(a.id)).toEqual(["100.0000", "1250.00"]);
    const noStore = await f.store.upload("post", "/inventory/import", file);
    expect(noStore.status).toBe(403);
  });

  it("sets stock directly via /inventory/set-stock and computes summary KPIs", async () => {
    const item = await f.item("FINISHED_GOOD");
    await prisma.item.update({ where: { id: item.id }, data: { defaultCost: "50", minStock: "10" } });

    expect(
      (await f.store.post("/inventory/set-stock", { id: randomUUID(), itemId: item.id, quantity: "25" })).status,
    ).toBe(403);

    const first = await f.ok(
      f.admin.post("/inventory/set-stock", {
        id: randomUUID(),
        itemId: item.id,
        quantity: "25",
        reason: "Initial count",
      }) as never,
    );
    expect(first.changed).toBe(true);
    expect(await f.stockOf(item.id)).toEqual(["25.0000", "1250.00"]);

    const same = await f.ok(
      f.admin.post("/inventory/set-stock", { id: randomUUID(), itemId: item.id, quantity: "25" }) as never,
    );
    expect(same).toEqual({ id: null, number: null, changed: false });

    const second = await f.ok(
      f.admin.post("/inventory/set-stock", { id: randomUUID(), itemId: item.id, quantity: "8" }) as never,
    );
    expect(second.changed).toBe(true);
    expect(await f.stockOf(item.id)).toEqual(["8.0000", "400.00"]);

    const summary = await f.ok(f.admin.get("/inventory/summary?type=FINISHED_GOOD") as never);
    expect(summary.totalProducts).toBeGreaterThanOrEqual(1);
    expect(summary.lowStockCount).toBeGreaterThanOrEqual(1);
    expect(summary.totalValue).toBeDefined();

    const storeSummary = await f.ok(f.store.get("/inventory/summary") as never);
    expect(storeSummary.totalValue).toBeUndefined();
  });

  it("updates manufacturing cost on stock-in when provided and inherits previous cost when omitted", async () => {
    const item = await f.item("FINISHED_GOOD");
    await prisma.item.update({ where: { id: item.id }, data: { defaultCost: "200" } });

    // Stock in 10 leaving cost blank -> uses 200 -> 2,000.00
    await f.ok(
      f.admin.post("/inventory/set-stock", {
        id: randomUUID(),
        itemId: item.id,
        quantity: "10",
      }) as never,
    );
    expect(await f.stockOf(item.id)).toEqual(["10.0000", "2000.00"]);

    // Stock in +10 (to 20) providing new cost 250 -> +2,500.00 -> 4,500.00, defaultCost becomes 250
    await f.ok(
      f.admin.post("/inventory/set-stock", {
        id: randomUUID(),
        itemId: item.id,
        quantity: "20",
        unitCost: "250",
      }) as never,
    );
    expect(await f.stockOf(item.id)).toEqual(["20.0000", "4500.00"]);
    const updated = await prisma.item.findUniqueOrThrow({ where: { id: item.id }, select: { defaultCost: true } });
    expect(Number(updated.defaultCost)).toBe(250);

    // Stock in +10 (to 30) leaving cost blank -> inherits 250 -> +2,500.00 -> 7,000.00
    await f.ok(
      f.admin.post("/inventory/set-stock", {
        id: randomUUID(),
        itemId: item.id,
        quantity: "30",
      }) as never,
    );
    expect(await f.stockOf(item.id)).toEqual(["30.0000", "7000.00"]);
  });

  it("reports processingOrders count and quantity only for PROCESSING orders", async () => {
    const item = await f.item("FINISHED_GOOD");
    const dealer = await prisma.dealer.create({
      data: {
        companyId: f.companyId,
        code: "D-INV-TEST",
        name: "Inv Test Dealer",
        creditMode: "UNLIMITED",
        creditDays: 30,
      },
    });
    const unit = await prisma.item.findUniqueOrThrow({
      where: { companyId_id: { companyId: f.companyId, id: item.id } },
      select: { unitId: true },
    });
    const order = await prisma.salesOrder.create({
      data: {
        companyId: f.companyId,
        number: "SO-INV-1",
        dealerId: dealer.id,
        date: new Date(`${today()}T00:00:00Z`),
        paymentDays: 0,
        status: "DRAFT",
        grossAmount: "600",
        discountAmount: "0",
        netAmount: "600",
        taxAmount: "0",
        total: "600",
        createdBy: (await prisma.user.findFirstOrThrow({ where: { memberships: { some: { companyId: f.companyId } } } })).id,
        lines: {
          create: {
            position: 1,
            itemId: item.id,
            unitId: unit.unitId,
            factor: "1",
            quantity: "12",
            listPrice: "50",
            unitPrice: "50",
            grossAmount: "600",
            discountAmount: "0",
            netAmount: "600",
            taxRate: "0",
            taxAmount: "0",
          },
        },
      },
    });

    const before = await f.ok(f.admin.get(`/inventory?search=${item.sku}`) as never);
    expect(before[0]).toMatchObject({ processingOrders: 1, processingQuantity: "12.0000" });

    // Once cancelled (or completed), it is no longer counted.
    await prisma.salesOrder.update({ where: { id: order.id }, data: { status: "CANCELLED" } });
    const after = await f.ok(f.admin.get(`/inventory?search=${item.sku}`) as never);
    expect(after[0]).toMatchObject({ processingOrders: 0, processingQuantity: "0.0000" });
  });
});

describe("a stock count", () => {
  it("needs an admin, and posts only the difference, also when stock moved in between", async () => {
    const [less, more, same] = [await f.item(), await f.item("PACKAGING"), await f.item()];
    await f.buy(less, "10", "10");
    await f.buy(more, "10", "4");
    await f.buy(same, "10", "1");
    const { id, res } = await draft(
      "COUNT",
      [
        { itemId: less.id, quantity: "8" },
        { itemId: more.id, quantity: "13" },
        { itemId: same.id, quantity: "10" },
      ],
      today(),
      f.store,
    );
    await f.ok(res as never);
    await f.ok(f.store.post(`/inventory/adjustments/${id}/submit`));
    expect((await f.store.post(`/inventory/adjustments/${id}/approve`)).status).toBe(403);
    expect(await f.stockOf(less.id)).toEqual(["10.0000", "100.00"]);

    // Five more arrive before the admin looks at the count.
    await f.buy(less, "5", "10");
    const shown = await f.ok(f.admin.get(`/inventory/adjustments/${id}`) as never);
    const lines = Object.fromEntries(
      shown.lines.map((line: { item: { id: string } }) => [line.item.id, line]),
    );
    expect(lines[less.id]).toMatchObject({ systemQuantity: "10.0000", difference: "-2.0000" });

    await f.ok(f.admin.post(`/inventory/adjustments/${id}/approve`));
    expect(await f.stockOf(less.id)).toEqual(["13.0000", "130.00"]);
    expect(await f.stockOf(more.id)).toEqual(["13.0000", "52.00"]);
    expect(await f.stockOf(same.id)).toEqual(["10.0000", "10.00"]);
    expect(await prisma.stockMovement.count({ where: { itemId: same.id } })).toBe(1);
  });

  it("values what was found without any stock at the usual cost", async () => {
    const item = await f.item();
    await prisma.item.update({ where: { id: item.id }, data: { defaultCost: "3.5" } });
    await adjust("COUNT", [{ itemId: item.id, quantity: "4" }]);
    expect(await f.stockOf(item.id)).toEqual(["4.0000", "14.00"]);
  });

  it("can be sent back, changed and cancelled before it is posted", async () => {
    const item = await f.item();
    const { id } = await draft("COUNT", [{ itemId: item.id, quantity: "4" }]);
    await f.ok(f.admin.post(`/inventory/adjustments/${id}/submit`));
    const change = {
      type: "COUNT",
      date: today(),
      reason: "Counted again",
      lines: [{ itemId: item.id, quantity: "0" }],
    };
    expect(codeOf(await f.admin.patch(`/inventory/adjustments/${id}`, change))).toBe("WRONG_STATUS");
    await f.ok(f.admin.post(`/inventory/adjustments/${id}/send-back`, { reason: "Count again" }));
    expect((await f.admin.patch(`/inventory/adjustments/${id}`, change)).status).toBe(204);
    await f.ok(f.admin.post(`/inventory/adjustments/${id}/cancel`));
    expect(await f.stockOf(item.id)).toEqual(["0.0000", "0.00"]);
  });
});

describe("limits", () => {
  it("never writes off more than there is, and saves nothing of a document that fails", async () => {
    const [plenty, scarce] = [await f.item(), await f.item()];
    await f.buy(plenty, "10", "1");
    await f.buy(scarce, "1", "1");
    const { id } = await draft("WRITE_OFF", [
      { itemId: plenty.id, quantity: "5" },
      { itemId: scarce.id, quantity: "2" },
    ]);
    const res = await approve(id);
    expect(codeOf(res)).toBe("INSUFFICIENT_STOCK");
    expect(res.body.error.details).toEqual({
      itemId: scarce.id,
      item: `${scarce.name} (${scarce.sku})`,
      available: "1.0000",
    });
    expect(await f.stockOf(plenty.id)).toEqual(["10.0000", "10.00"]);
    expect((await f.ok(f.admin.get(`/inventory/adjustments/${id}`) as never)).status).toBe("PENDING");
  });

  it("does not reverse opening stock that was used since", async () => {
    const item = await f.item();
    const id = await adjust("OPENING", [{ itemId: item.id, quantity: "10", unitCost: "5" }]);
    await adjust("WRITE_OFF", [{ itemId: item.id, quantity: "1" }]);
    const res = await f.admin.post(`/inventory/adjustments/${id}/reverse`, { reason: "Too late" });
    expect(codeOf(res)).toBe("INSUFFICIENT_STOCK");

    // The quantity is there again, but at another cost.
    await f.buy(item, "1", "9");
    const again = await f.admin.post(`/inventory/adjustments/${id}/reverse`, { reason: "Too late" });
    expect(codeOf(again)).toBe("DEPENDS_ON_LATER");
  });
});

describe("the stock list and the stock card", () => {
  it("warns below the minimum, filters, and exports", async () => {
    const [low, enough] = [await f.item(), await f.item()];
    await prisma.item.updateMany({ where: { id: { in: [low.id, enough.id] } }, data: { minStock: "5" } });
    await f.buy(low, "4", "1");
    await f.buy(enough, "5", "1");
    const ids = async (query: string) =>
      (await f.ok(f.admin.get(`/inventory?pageSize=100&${query}`) as never)).map(
        (row: { id: string }) => row.id,
      );
    expect(await ids("low=true")).toContain(low.id);
    expect(await ids("low=true")).not.toContain(enough.id);
    expect(await ids(`search=${low.sku}`)).toEqual([low.id]);
    expect(await ids("search=%25")).toEqual([]);
    expect(await ids("type=PACKAGING&sort=available&order=desc")).not.toContain(low.id);

    const file = await f.admin.download(`/inventory/export?search=${low.sku}`);
    expect((await readRows(file.body)).at(-1)).toContain(4);
    expect((await f.store.get("/inventory/export")).status).toBe(403);
  });

  it("shows opening, in, out and closing of a period, with the stock after every movement", async () => {
    const item = await f.item();
    const line = { itemId: item.id, quantity: "100", unitCost: "2" };
    await adjust("OPENING", [line], addDays(today(), -30));
    await adjust("WRITE_OFF", [{ itemId: item.id, quantity: "10" }], addDays(today(), -10));
    await f.buy(item, "30", "2");
    const card = (query = "") => f.ok(f.admin.get(`/inventory/card/${item.id}${query}`) as never);

    const all = await card();
    expect(all).toMatchObject({ opening: "0.0000", stockIn: "130.0000", stockOut: "10.0000", closing: "120.0000" });
    expect(all.movements.map((row: { kind: string; balance: string }) => [row.kind, row.balance])).toEqual([
      ["opening", "100.0000"],
      ["write_off", "90.0000"],
      ["receipt", "120.0000"],
    ]);
    expect(all.movements[2]).toMatchObject({ sourceType: "goodsReceipt", balanceValue: "240.00" });
    expect(all.movements[2].sourceNumber).toMatch(/^GRN-/);

    const middle = await card(`?from=${addDays(today(), -20)}&to=${addDays(today(), -5)}`);
    expect(middle).toMatchObject({
      opening: "100.0000",
      stockIn: "0.0000",
      stockOut: "10.0000",
      closing: "90.0000",
      closingValue: "180.00",
    });
    expect(middle.movements).toHaveLength(1);
  });

  it("shows sales only what can be sold, without values", async () => {
    const [raw, finished] = [await f.item(), await f.item("FINISHED_GOOD")];
    await adjust("OPENING", [{ itemId: finished.id, quantity: "3", unitCost: "777" }]);
    const list = await f.sales.get("/inventory?pageSize=100");
    const ids = list.body.data.map((row: { id: string }) => row.id);
    expect(ids).toContain(finished.id);
    expect(ids).not.toContain(raw.id);
    expect(list.text).not.toMatch(/value|averageCost|777\.00|2331\.00/);
    expect((await f.sales.get(`/inventory/card/${raw.id}`)).status).toBe(404);
    expect((await f.sales.get(`/inventory/card/${finished.id}`)).text).not.toMatch(/alue|777\.00|2331\.00/);
  });
});

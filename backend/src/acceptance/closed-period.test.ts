import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { addDays, today, toDate } from "../lib/dates.js";
import { prisma } from "../lib/prisma.js";
import { createMarket, type Market } from "../testing/market.js";

type Client = Market["admin"];
type Step = { by: Client; path: string; body?: object };

const day = addDays(today(), -1);
/** The last day of the month before, which is when a salary of that month is an expense. */
const lastMonth = addDays(`${today().slice(0, 7)}-01`, -1).slice(0, 7);

let m: Market;
/** Every kind of document, dated in the period that is going to be closed, one step from the books. */
let steps: Record<string, Step>;
/** Documents that were posted before it was closed. */
let posted: Record<string, string>;

const codeOf = (res: { body: { error?: { code: string } } }) => res.body.error?.code;
const take = ({ by, path, body }: Step) => by.post(path, body);
const close = (through: string | null) =>
  m.ok(m.admin.post("/accounts/closing", { through, reason: "Month end" }));

/** Everything in the books up to a day: how much, and on which accounts. */
async function booksUntil(until: string) {
  const where = { companyId: m.companyId, entry: { date: { lte: toDate(until) } } };
  const lines = await prisma.journalLine.groupBy({
    by: ["accountId"],
    where,
    _sum: { debit: true, credit: true },
    _count: true,
    orderBy: { accountId: "asc" },
  });
  const movements = await prisma.stockMovement.aggregate({
    where: { companyId: m.companyId, date: { lte: toDate(until) } },
    _sum: { quantity: true, value: true },
    _count: true,
  });
  return JSON.stringify([lines, movements]);
}

beforeAll(async () => {
  m = await createMarket("Closed period");
  const { admin, accounts, store, ok, cash, bank } = m;
  const at = { date: day };
  const supplierId = await m.supplier();
  const dealerId = await m.dealer();
  const { id: employeeId } = await ok(admin.post("/employees", { name: "Test Person" }));
  const { id: rentId } = await prisma.account.findFirstOrThrow({
    where: { companyId: m.companyId, systemKey: "otherExpenses" },
  });

  /** An item of its own for every document, so none waits for the stock of another. */
  async function bought(type: Parameters<Market["item"]>[0] = "TRADING_GOOD") {
    const item = await m.item(type);
    await prisma.item.update({ where: { id: item.id }, data: { dealerPrice: "100" } });
    const order = await m.approvedOrder(supplierId, [m.lineOf(item, "100", "60")], at);
    return { item, order, receiptId: await m.receive(order, ["50"], at) };
  }
  async function delivered() {
    const { item } = await bought();
    const order = await m.order(dealerId, [m.sell(item, "10")], at);
    return { order, invoice: await m.deliver(order, ["4"], at) };
  }
  async function draft(by: Client, path: string, body: object, ...actions: string[]) {
    const id = randomUUID();
    await ok(by.post(path, { id, ...at, ...body }));
    for (const action of actions) await ok(by.post(`${path}/${id}/${action}`));
    return id;
  }
  const money = { amount: "10", method: "CASH", accountId: cash };
  const receiptLine = async (receiptId: string) =>
    (await prisma.goodsReceiptLine.findFirstOrThrow({ where: { companyId: m.companyId, receiptId } })).id;

  const [forReturn, forBill, forCount, sold, soldToo] = [
    await bought(),
    await bought(),
    await bought(),
    await delivered(),
    await delivered(),
  ];
  const more = await bought();
  const resin = await bought("RAW_MATERIAL");
  const coat = await m.item("FINISHED_GOOD");
  const fresh = await m.item();
  const salaryId = await draft(accounts, "/salaries", { employeeId, month: lastMonth, payable: "9000" }, "post");
  const { id: other } = await ok(admin.post("/employees", { name: "Second Person" }));
  const cheque = { ...money, dealerId, method: "CHEQUE", accountId: bank, reference: "C-1" };
  await m.ok(accounts.post("/payments", { ...m.paymentBody(dealerId, "5000"), ...at }));
  const advance = await prisma.dealerPayment.findFirstOrThrow({ where: { companyId: m.companyId, dealerId } });
  await ok(accounts.post(`/payments/${advance.id}/post`));

  const act = async (by: Client, path: string, action: string, id: string, body?: object) => ({
    by,
    path: `${path}/${id}/${action}`,
    body,
  });
  steps = {
    voucher: await act(admin, "/accounts/entries", "approve", await draft(admin, "/accounts/entries", {
      type: "EXPENSE", title: "Rent", amount: "10", accountId: cash, otherAccountId: rentId,
    })),
    "goods receipt": await act(store, "/goods-receipts", "post", await draft(store, "/goods-receipts", {
      orderId: more.order.id, lines: [{ orderLineId: more.order.lines[0].id, accepted: "5" }],
    })),
    "purchase return": await act(admin, "/purchase-returns", "post", await draft(store, "/purchase-returns", {
      receiptId: forReturn.receiptId, reason: "Leaking", lines: [{ receiptLineId: await receiptLine(forReturn.receiptId), quantity: "2" }],
    })),
    "supplier bill": await act(accounts, "/supplier-bills", "post", await draft(accounts, "/supplier-bills", {
      supplierId, receiptIds: [forBill.receiptId], invoiceNumber: "B-1", dueDate: day, netAmount: "3000",
    })),
    "supplier payment": await act(accounts, "/supplier-payments", "post", await draft(accounts, "/supplier-payments", { ...money, supplierId })),
    "stock count": await act(admin, "/inventory/adjustments", "approve", await draft(store, "/inventory/adjustments", {
      type: "COUNT", reason: "Counted", lines: [{ itemId: forCount.item.id, quantity: "49" }],
    }, "submit")),
    "opening stock": await act(admin, "/inventory/adjustments", "approve", await draft(admin, "/inventory/adjustments", {
      type: "OPENING", reason: "Start", lines: [{ itemId: fresh.id, quantity: "5", unitCost: "2" }],
    }, "submit")),
    production: await act(admin, "/production", "approve", await draft(store, "/production", {
      outputItemId: coat.id, goodQuantity: "8", lines: [{ itemId: resin.item.id, unitId: resin.item.unitId, quantity: "10" }],
    }, "submit")),
    delivery: await act(store, "/deliveries", "post", await draft(store, "/deliveries", {
      orderId: sold.order.id, lines: [{ orderLineId: sold.order.lines[0].id, quantity: "2" }],
    })),
    "sales return": await act(admin, "/sales-returns", "approve", await draft(admin, "/sales-returns", {
      invoiceId: soldToo.invoice.id, reason: "Broken", lines: [{ invoiceLineId: soldToo.invoice.lines[0].id, good: "1" }],
    }, "submit")),
    "dealer payment": await act(accounts, "/payments", "post", await draft(accounts, "/payments", { ...money, dealerId })),
    cheque: await act(accounts, "/payments", "clear", await draft(accounts, "/payments", cheque, "post"), at),
    refund: await act(accounts, "/refunds", "post", await draft(accounts, "/refunds", { ...money, dealerId, reason: "Asked for it" })),
    salary: await act(accounts, "/salaries", "post", await draft(accounts, "/salaries", { employeeId: other, month: lastMonth, payable: "8000" })),
    "part of a salary": { by: accounts, path: `/salaries/${salaryId}/pay`, body: { ...money, ...at, id: randomUUID() } },
    "salary advance": { by: accounts, path: "/salary-payments", body: { ...money, ...at, id: randomUUID(), employeeId } },
    "opening due of a dealer": { by: admin, path: `/dealers/${await m.dealer()}/opening-balance`, body: { amount: "500", ...at } },
    "opening due to a supplier": { by: admin, path: `/suppliers/${await m.supplier()}/opening-balance`, body: { amount: "500", ...at } },
    "new dealer with a due": { by: admin, path: "/dealers", body: { name: "Late Dealer", creditMode: "UNLIMITED", creditLimit: "0", creditDays: 30, openingBalance: "100", openingDate: day } },
  };
  posted = {
    "/supplier-payments": await draft(accounts, "/supplier-payments", { ...money, supplierId }, "post"),
    "/payments": await draft(accounts, "/payments", { ...money, dealerId }, "post"),
    "/accounts/entries": await draft(admin, "/accounts/entries", { type: "CAPITAL", title: "Start", amount: "10", accountId: cash }, "approve"),
    "/goods-receipts": (await bought()).receiptId,
    "/salaries": await draft(accounts, "/salaries", { employeeId: (await ok(admin.post("/employees", { name: "Third Person" }))).id, month: lastMonth, payable: "7000" }, "post"),
  };
}, 60_000);

describe("AT-13: a period that is closed", () => {
  it("takes nothing any more, whatever kind of document it is", async () => {
    await close(day);
    const before = await booksUntil(today());
    const answers: Record<string, string | undefined> = {};
    for (const [name, step] of Object.entries(steps)) answers[name] = codeOf(await take(step));
    expect(answers).toEqual(Object.fromEntries(Object.keys(steps).map((name) => [name, "PERIOD_CLOSED"])));
    expect(await booksUntil(today())).toBe(before);
    expect(await prisma.dealer.count({ where: { companyId: m.companyId, name: "Late Dealer" } })).toBe(0);
  }, 60_000);

  it("stays as it was when something in it is reversed: that is booked today, the other way round", async () => {
    const before = await booksUntil(day);
    for (const [path, id] of Object.entries(posted)) {
      expect(codeOf(await m.admin.post(`${path}/${id}/reverse`, {})), path).toBe("VALIDATION_FAILED");
      await m.ok(m.admin.post(`${path}/${id}/reverse`, { reason: "Typing mistake" }));
      const again = await m.admin.post(`${path}/${id}/reverse`, { reason: "Typing mistake" });
      expect(again.status, path).toBe(409);
    }
    expect(await booksUntil(day)).toBe(before);

    // Each of them is balanced, says why, and is the exact opposite of what it takes back.
    const reversals = await prisma.journalEntry.findMany({
      where: { companyId: m.companyId, reversalOfId: { not: null } },
      include: { lines: true, reversalOf: { include: { lines: true } } },
    });
    expect(reversals).toHaveLength(Object.keys(posted).length);
    const sides = (lines: { accountId: string; debit: unknown; credit: unknown }[], turned: boolean) =>
      lines.map(({ accountId, debit, credit }) => [accountId, ...(turned ? [credit, debit] : [debit, credit])].join()).sort();
    for (const { date, reason, lines, reversalOf } of reversals) {
      expect(date).toEqual(toDate(today()));
      expect(reason).toBe("Typing mistake");
      expect(sides(lines, false)).toEqual(sides(reversalOf!.lines, true));
    }
    await m.expectBooksToAgree();
  }, 60_000);

  it("takes the same documents once it is open again", async () => {
    await close(null);
    for (const [name, step] of Object.entries(steps)) {
      const res = await take(step);
      expect(res.status, `${name}: ${JSON.stringify(res.body)}`).toBeLessThan(300);
    }
    await m.expectBooksToAgree();
    const { checks } = await m.ok(m.admin.get("/accounts/closing"));
    expect(checks.filter(({ agrees }: { agrees: boolean }) => !agrees)).toEqual([]);
  }, 60_000);
});

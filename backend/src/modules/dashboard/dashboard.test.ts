import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, today } from "../../lib/dates.js";
import { Decimal } from "../../lib/money.js";
import { prisma } from "../../lib/prisma.js";
import { signInAs } from "../../testing/client.js";
import { createTestCompany, createTestItem, createTestUser } from "../../testing/fixtures.js";
import { createMarket, type Market } from "../../testing/market.js";

type Client = Market["admin"];
type Event = { day: string; quantity: string; paid: string; spent: string };

let m: Market;
let stranger: Client;
let dealerId: string;
let otherExpenses: string;

/** First day of the month that is so many months ago. */
const month = (ago: number) => {
  const [year, number] = today().split("-").map(Number) as [number, number];
  return new Date(Date.UTC(year, number - 1 - ago, 1)).toISOString().slice(0, 10);
};
const open = (query = "", by: Client = m.admin) => m.ok(by.get(`/dashboard?${query}`));
const totals = async (report: string, days: { from: string; to: string }, by: Client = m.admin) =>
  (await by.get(`/reports/${report}?from=${days.from}&to=${days.to}`)).body.meta.totals;

/** Buys for 60 and sells for 100 on one day, collects something and spends something. */
async function trade({ day, quantity, paid, spent }: Event) {
  const item = await m.item("TRADING_GOOD");
  await prisma.item.update({ where: { id: item.id }, data: { dealerPrice: "100" } });
  const supplierId = await m.supplier();
  const bought = await m.approvedOrder(supplierId, [m.lineOf(item, quantity, "60")], { date: day });
  await m.receive(bought, [quantity], { date: day });
  const order = await m.order(dealerId, [m.sell(item, quantity)], { date: day });
  await m.deliver(order, [quantity], { date: day });
  const payment = m.paymentBody(dealerId, paid, { date: day });
  await m.ok(m.accounts.post("/payments", payment));
  await m.ok(m.accounts.post(`/payments/${payment.id}/post`));
  const voucher = { id: randomUUID(), type: "EXPENSE", date: day, title: "Test", amount: spent };
  await m.ok(
    m.admin.post("/accounts/entries", {
      ...voucher,
      accountId: m.cash,
      otherAccountId: otherExpenses,
    }),
  );
  await m.ok(m.admin.post(`/accounts/entries/${voucher.id}/approve`));
}

const srdExample: Event = { day: today(), quantity: "100", paid: "5000", spent: "1000" };
const earlier: Event[] = [
  { day: addDays(month(9), 4), quantity: "7", paid: "300", spent: "11" },
  { day: addDays(month(5), 27), quantity: "13", paid: "450.50", spent: "22.25" },
  { day: month(2), quantity: "17", paid: "1700", spent: "33" },
  { day: addDays(month(0), -1), quantity: "19", paid: "10", spent: "44" },
  { day: month(0), quantity: "23", paid: "20", spent: "55" },
];

/** What a period should show, added up by hand. */
function expected(events: Event[], from: string, to: string) {
  const mine = events.filter(({ day }) => day >= from && day <= to);
  const add = (pick: (event: Event) => Decimal | string) =>
    mine.reduce((all, event) => all.plus(pick(event)), new Decimal(0));
  const sales = add(({ quantity }) => new Decimal(quantity).times(100));
  const expense = add(({ quantity, spent }) => new Decimal(quantity).times(60).plus(spent));
  return {
    sales: sales.toFixed(2),
    collections: add(({ paid }) => paid).toFixed(2),
    income: sales.toFixed(2),
    expense: expense.toFixed(2),
    profit: sales.minus(expense).toFixed(2),
  };
}

beforeAll(async () => {
  m = await createMarket("Dashboard");
  await m.settings({ blockOverdue: false });
  stranger = await signInAs((await createTestCompany("Dashboard 2")).admin.email);
  dealerId = await m.dealer();
  ({ id: otherExpenses } = await prisma.account.findFirstOrThrow({
    where: { companyId: m.companyId, systemKey: "otherExpenses" },
  }));
});
afterAll(() => m.expectBooksToAgree());

describe("the SRD example", () => {
  it("shows 10,000 sold, 5,000 collected and a profit of 3,000", async () => {
    await trade(srdExample);
    const shown = await open();
    expect(shown).toMatchObject({
      from: month(0),
      to: today(),
      sales: { net: "10000.00", today: "10000.00" },
      collections: { received: "5000.00", today: "5000.00" },
      dues: { due: "5000.00", overdue: "0.00", advance: "0.00" },
      result: { income: "10000.00", expense: "7000.00", profit: "3000.00" },
    });
    expect(shown.money).toEqual([
      expect.objectContaining({ id: m.cash, balance: await m.balanceOf("cash") }),
      expect.objectContaining({ id: m.bank, balance: "0.00" }),
    ]);
    expect(shown.orders).toHaveLength(1);
    expect(shown.orders[0]).toMatchObject({ status: "DELIVERED", total: "10000.00" });
  });
});

describe("any period", () => {
  const events = [...earlier, srdExample];
  beforeAll(async () => {
    for (const event of earlier) await trade(event);
    await m.ok(
      m.admin.patch("/settings/profile", {
        name: "Dashboard",
        financialYearStart: Number(month(9).slice(5, 7)),
      }),
    );
  }, 60_000);

  const periods: [query: string, from: string, to: string, months: number][] = [
    ["", month(0), today(), 6],
    ["period=today", today(), today(), 6],
    ["period=lastMonth", month(1), addDays(month(0), -1), 6],
    ["period=year", month(9), today(), 10],
    [`from=${month(5)}&to=${addDays(month(1), 10)}`, month(5), addDays(month(1), 10), 6],
    [`from=${month(40)}&to=${today()}`, month(40), today(), 12],
    [`to=${addDays(month(4), -1)}`, month(5), addDays(month(4), -1), 6],
  ];

  it.each(periods)("with %s adds up by hand, in the reports and in the books", async (query, from, to, count) => {
    const shown = await open(query);
    const wanted = expected(events, from, to);
    expect(shown).toMatchObject({
      from,
      to,
      sales: { net: wanted.sales, today: "10000.00" },
      collections: { received: wanted.collections, today: "5000.00" },
      result: { income: wanted.income, expense: wanted.expense, profit: wanted.profit },
    });
    expect((await totals("sales", shown)).net).toBe(shown.sales.net);
    expect((await totals("collections", shown)).received).toBe(shown.collections.received);
    expect((await totals("income-expense", shown)).result).toBe(shown.result.profit);
    const statement = (await m.admin.get(`/reports/profit-loss?from=${from}&to=${to}`)).body.data;
    expect(statement.at(-1).values).toEqual({ account: "Net profit", amount: shown.result.profit });

    // The charts always have whole months, also when the period starts or ends in the middle.
    expect(shown.months).toHaveLength(count);
    expect(shown.months.at(-1).month).toBe(`${to.slice(0, 7)}-01`);
    for (const row of shown.months) {
      const { sales, collections, income, expense } = expected(
        events,
        row.month,
        `${row.month.slice(0, 7)}-31`,
      );
      expect(row).toEqual({ month: row.month, sales, collections, income, expense });
    }
  });

  it("is refused when it ends before it starts", async () => {
    expect((await m.admin.get(`/dashboard?from=${today()}&to=${month(1)}`)).status).toBe(422);
    expect((await m.admin.get(`/dashboard?from=${addDays(today(), 1)}`)).status).toBe(422);
    expect((await m.admin.get("/dashboard?period=century")).status).toBe(422);
  });

  it("does not change what is owed, in stock and in cash now", async () => {
    const [before, after] = [await open("period=lastMonth"), await open("period=year")];
    for (const key of ["dues", "stock", "money", "products", "dealers", "orders"]) {
      expect(after[key], key).toEqual(before[key]);
    }
    const { dues, money } = after;
    expect(dues.due).toBe(await m.balanceOf("receivables"));
    // Everything older than the 30 days to pay.
    const late = (await m.admin.get("/receivables")).body.meta.totals.overdue;
    expect(Number(late)).toBeGreaterThan(0);
    expect(dues.overdue).toBe(late);
    expect(money[0].balance).toBe(await m.balanceOf("cash"));
  });
});

describe("stock", () => {
  it("is added up per kind and unit, and is worth what the books say", async () => {
    const { companyId } = m;
    const paint = await createTestItem(companyId, { type: "FINISHED_GOOD" });
    const more = await createTestItem(companyId, { type: "FINISHED_GOOD" });
    const thinner = await createTestItem(companyId, { type: "FINISHED_GOOD" });
    const litre = await prisma.masterValue.create({ data: { companyId, kind: "UNIT", name: "Litre" } });
    await prisma.item.update({ where: { id: thinner.id }, data: { unitId: litre.id } });
    const lines = [
      { itemId: paint.id, quantity: "12", unitCost: "10" },
      { itemId: more.id, quantity: "8", unitCost: "5" },
      { itemId: thinner.id, quantity: "2.5", unitCost: "4" },
    ];
    const id = randomUUID();
    const body = { id, type: "OPENING", date: today(), reason: "Test", lines };
    await m.ok(m.admin.post("/inventory/adjustments", body));
    await m.ok(m.admin.post(`/inventory/adjustments/${id}/submit`));
    await m.ok(m.admin.post(`/inventory/adjustments/${id}/approve`));

    const { stock } = await open();
    expect(stock).toEqual([
      {
        type: "FINISHED_GOOD",
        quantities: [
          { unit: "Piece", quantity: "20.0000" },
          { unit: "Litre", quantity: "2.5000" },
        ],
        value: await m.balanceOf("finishedGoods"),
      },
      // Everything that was bought was sold again.
      { type: "TRADING_GOOD", quantities: [{ unit: "Piece", quantity: "0.0000" }], value: "0.00" },
    ]);
  });
});

describe("permissions", () => {
  const counts = async (by: Client) => ({
    products: (await by.get("/products?status=active")).body.meta?.total,
    dealers: (await by.get("/dealers?status=active")).body.meta?.total,
  });

  it("count the same products and dealers as the lists", async () => {
    await m.dealer({ isActive: false });
    for (const client of [m.admin, m.accounts]) {
      const { products, dealers } = await open("", client);
      expect({ products, dealers }).toEqual(await counts(client));
    }
  });

  it("show sales people their own dealers and nothing about cost, profit or cash", async () => {
    const { companyId } = m;
    const user = await createTestUser(companyId, "sales");
    const client = await signInAs(user.email);
    const nothing = await open("period=year", client);
    expect(nothing).toMatchObject({
      dealers: 0,
      sales: { net: "0.00", today: "0.00" },
      collections: { received: "0.00", today: "0.00" },
      dues: { due: "0.00", overdue: "0.00", advance: "0.00" },
      orders: [],
    });

    const mine = await m.dealer({ openingBalance: "-70", openingDate: today() });
    await prisma.dealer.update({ where: { id: mine }, data: { salesExecutiveId: user.id } });
    await m.pay(mine, "30");
    const shown = await open("period=year", client);
    expect(shown).toMatchObject({
      dealers: 1,
      collections: { received: "30.00", today: "30.00" },
      dues: { due: "0.00", advance: "100.00" },
    });
    expect(shown.stock.map(({ type }: { type: string }) => type)).toEqual(["FINISHED_GOOD", "TRADING_GOOD"]);
    expect(JSON.stringify(shown)).not.toMatch(/value|cost|profit|income|expense|result|money/i);
    expect(await counts(client)).toEqual({ products: shown.products, dealers: 1 });
  });

  it("show the factory its stock and orders, and no money of dealers", async () => {
    const shown = await open("", m.store);
    expect(Object.keys(shown).sort()).toEqual(["from", "months", "orders", "products", "stock", "to"]);
    expect(Object.keys(shown.months[0])).toEqual(["month"]);
    expect(JSON.stringify(shown.stock)).not.toContain("value");
  });

  it("keep out companies without a share in this one, and roles without a dashboard", async () => {
    const other = await open("period=year", stranger);
    expect(other).toMatchObject({
      products: 0,
      dealers: 0,
      sales: { net: "0.00" },
      dues: { due: "0.00" },
      result: { profit: "0.00" },
      stock: [],
      orders: [],
    });
    expect(other.money.map(({ balance }: { balance: string }) => balance)).toEqual(["0.00"]);

    const { companyId } = m;
    const role = await prisma.role.create({
      data: { companyId, name: "No dashboard", permissions: ["products.view"] },
    });
    const user = await createTestUser(companyId, "sales");
    await prisma.membership.updateMany({ where: { companyId, userId: user.id }, data: { roleId: role.id } });
    const client = await signInAs(user.email);
    expect((await client.get("/dashboard")).status).toBe(403);
    expect(await m.ok(client.get("/notifications"))).toEqual([]);
  });
});

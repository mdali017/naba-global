import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, today } from "../../lib/dates.js";
import { signInAs } from "../../testing/client.js";
import { createTestCompany } from "../../testing/fixtures.js";
import { createMarket, type Market } from "../../testing/market.js";

type Account = { id: string; systemKey: string | null; group: string; balance: string };

let m: Market;
let stranger: Awaited<ReturnType<typeof signInAs>>;
beforeAll(async () => {
  m = await createMarket("Accounts");
  stranger = await signInAs((await createTestCompany("Accounts 2")).admin.email);
});
afterAll(() => m.expectBooksToAgree());

const codeOf = (res: { body: { error?: { code: string } } }) => res.body.error?.code;
const chart = async (): Promise<Account[]> => m.ok(m.admin.get("/accounts/chart"));
const account = async (key: string) => (await chart()).find((row) => row.systemKey === key)!;
const entry = (type: string, amount: string, extra: object = {}) => ({
  id: randomUUID(),
  type,
  date: today(),
  title: `Test ${type}`,
  amount,
  accountId: m.cash,
  ...extra,
});
async function book(body: { id: string }, by = m.admin) {
  await m.ok(by.post("/accounts/entries", body));
  await m.ok(by.post(`/accounts/entries/${body.id}/approve`));
  return body.id;
}

describe("the SRD example of module 11", () => {
  it("10,000 sold - 6,000 cost - 1,000 expense is 3,000, whatever is collected", async () => {
    const profit = async () => {
      const rows = await chart();
      const of = (key: string) => Number(rows.find((row) => row.systemKey === key)!.balance);
      return of("sales") - of("costOfSales") - of("otherExpenses");
    };
    const before = await profit();
    const item = await m.goods("100", { stock: "100", cost: "60" });
    const dealerId = await m.dealer();
    await m.invoice(dealerId, [m.sell(item, "100")]);
    const { id: otherAccountId } = await account("otherExpenses");
    await book(entry("EXPENSE", "1000", { otherAccountId }));
    expect((await profit()) - before).toBe(3000);
    await m.pay(dealerId, "5000");
    expect((await profit()) - before).toBe(3000);
  });
});

describe("vouchers", () => {
  it("book each kind of money to the right side", async () => {
    const rent = (await m.ok(m.admin.post("/accounts/chart", { name: "Office rent", group: "expense" }))).id;
    const cash = async () => Number((await account("cash")).balance);
    const start = await cash();
    await book(entry("CAPITAL", "50000"));
    await book(entry("LOAN", "20000"));
    await book(entry("EXPENSE", "3000", { otherAccountId: rent }));
    await book(entry("TRANSFER", "10000", { otherAccountId: m.bank }));
    await book(entry("REPAYMENT", "5000"));
    await book(entry("ASSET", "7000", { title: "Mixing machine" }));
    await book(entry("DRAWING", "1000"));
    await book(entry("OPENING", "400"));
    expect((await cash()) - start).toBe(50000 + 20000 - 3000 - 10000 - 5000 - 7000 - 1000 + 400);
    expect((await account("loans")).balance).toBe("15000.00");
    expect((await account("fixedAssets")).balance).toBe("7000.00");
    expect((await account("capital")).balance).toBe("50000.00");
    expect((await chart()).find((row) => row.id === rent)).toMatchObject({
      group: "expense",
      balance: "3000.00",
    });
  });

  it("are refused with accounts that do not fit, and saved once", async () => {
    const { id: receivables } = await account("receivables");
    const { id: sales } = await account("sales");
    for (const otherAccountId of [receivables, sales, m.bank, randomUUID(), undefined]) {
      const res = await m.admin.post("/accounts/entries", entry("EXPENSE", "10", { otherAccountId }));
      expect(res.status).toBe(422);
    }
    expect(
      (await m.admin.post("/accounts/entries", entry("TRANSFER", "10", { otherAccountId: m.cash }))).status,
    ).toBe(422);
    const body = entry("CAPITAL", "10");
    const first = await m.ok(m.admin.post("/accounts/entries", body));
    expect(await m.ok(m.admin.post("/accounts/entries", body))).toEqual(first);
    await m.ok(m.admin.post(`/accounts/entries/${body.id}/reject`, { reason: "Not needed" }));
    expect(codeOf(await m.admin.post(`/accounts/entries/${body.id}/approve`))).toBe("WRONG_STATUS");
  });

  it("by hand have to balance and leave dealers, suppliers and stock alone", async () => {
    const { id: other } = await account("otherExpenses");
    const { id: tax } = await account("outputTax");
    const { id: stock } = await account("rawMaterials");
    const journal = (lines: object[]) => ({
      id: randomUUID(),
      type: "JOURNAL",
      date: today(),
      title: "By hand",
      lines,
    });
    const send = (lines: object[]) => m.admin.post("/accounts/entries", journal(lines));
    const uneven = await send([
      { accountId: other, debit: "100" },
      { accountId: m.cash, credit: "99.99" },
    ]);
    expect(uneven.body.error).toMatchObject({ code: "NOT_BALANCED", details: { difference: "0.01" } });
    expect(
      (await send([{ accountId: stock, debit: "5" }, { accountId: m.cash, credit: "5" }])).status,
    ).toBe(422);
    // VAT that is paid to the government.
    const id = await book(
      journal([
        { accountId: tax, debit: "60" },
        { accountId: other, debit: "40" },
        { accountId: m.cash, credit: "100" },
      ]),
    );
    expect((await account("outputTax")).balance).toBe("-60.00");
    await m.ok(m.admin.post(`/accounts/entries/${id}/reverse`, { reason: "Typing mistake" }));
    expect((await account("outputTax")).balance).toBe("0.00");
  });

  it("are posted by accounts, except those only the owner decides", async () => {
    const { id: otherAccountId } = await account("otherExpenses");
    const id = await book(entry("EXPENSE", "20", { otherAccountId }), m.accounts);
    expect((await m.accounts.post(`/accounts/entries/${id}/reverse`, { reason: "Oops" })).status).toBe(403);
    const drawing = entry("DRAWING", "20");
    await m.ok(m.accounts.post("/accounts/entries", drawing));
    expect((await m.accounts.post(`/accounts/entries/${drawing.id}/approve`)).status).toBe(403);
    await m.ok(m.admin.post(`/accounts/entries/${drawing.id}/approve`));
    for (const client of [m.sales, m.store]) {
      expect((await client.get("/accounts/entries")).status).toBe(403);
    }
    expect((await stranger.get(`/accounts/entries/${id}`)).status).toBe(404);
  });
});

describe("the bank book", () => {
  it("shows what the bank has not seen yet", async () => {
    const day = today();
    const path = `/accounts/book?accountId=${m.bank}&from=${day}&to=${day}`;
    const start = await m.ok(m.accounts.get(path));
    await book(entry("CAPITAL", "900", { accountId: m.bank }));
    const { id: otherAccountId } = await account("financeCosts");
    await book(entry("EXPENSE", "150", { accountId: m.bank, otherAccountId }));
    const now = await m.ok(m.accounts.get(path));
    expect(Number(now.closing) - Number(start.closing)).toBe(750);
    expect(now.onStatement).toBe("0.00");
    for (const { id } of now.rows) {
      await m.ok(m.accounts.post(`/accounts/book/${id}/match`, { matched: true }));
    }
    const done = await m.ok(m.accounts.get(path));
    expect(done.onStatement).toBe(done.closing);
    expect(done.rows.at(-1)).toMatchObject({ balance: done.closing, matched: true });
    await m.ok(m.accounts.post(`/accounts/book/${done.rows.at(-1).id}/match`, { matched: false }));
    expect((await stranger.get(path)).status).toBe(404);
    expect((await m.ok(m.accounts.get(path))).onStatement).not.toBe(done.closing);
  });
});

describe("closing a month", () => {
  it("needs books that agree, and then takes nothing before that day", async () => {
    const state = await m.ok(m.admin.get("/accounts/closing"));
    expect(state.checks).toHaveLength(5);
    expect(state.checks.every((check: { agrees: boolean }) => check.agrees), JSON.stringify(state)).toBe(true);
    const through = addDays(today(), -3);
    expect((await m.accounts.post("/accounts/closing", { through, reason: "Month end" })).status).toBe(403);
    expect((await m.admin.post("/accounts/closing", { through: today(), reason: "Early" })).status).toBe(422);
    await m.ok(m.admin.post("/accounts/closing", { through, reason: "Month end" }));

    const late = entry("CAPITAL", "10", { date: through });
    await m.ok(m.admin.post("/accounts/entries", late));
    expect(codeOf(await m.admin.post(`/accounts/entries/${late.id}/approve`))).toBe("PERIOD_CLOSED");
    await m.ok(m.admin.post("/accounts/closing", { through: null, reason: "Forgot a voucher" }));
    await m.ok(m.admin.post(`/accounts/entries/${late.id}/approve`));
    expect((await m.ok(m.admin.get("/accounts/closing"))).closedThrough).toBeNull();
  });
});

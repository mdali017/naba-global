import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { addDays, today, toDate } from "../../lib/dates.js";
import { prisma } from "../../lib/prisma.js";
import { atOnce, hasNoGaps, tally } from "../../testing/at-once.js";
import { createMarket, type Market } from "../../testing/market.js";

// The usual test database does one thing at a time. See TEST_DATABASE_URL in global-setup.ts.
describe.skipIf(inject("connections") === 1)("books kept by many people at the same moment", () => {
  let m: Market;
  beforeAll(async () => {
    m = await createMarket("Accounts at once");
  }, 60_000);

  afterAll(async () => {
    await m.expectBooksToAgree();
    const { checks } = await m.ok(m.admin.get("/accounts/closing"));
    expect(checks.filter((check: { agrees: boolean }) => !check.agrees)).toEqual([]);
    const where = { companyId: m.companyId };
    const rows = await prisma.journalEntry.findMany({ where, select: { number: true } });
    expect(hasNoGaps(rows.map((row) => row.number))).toBe(true);
  });

  const month = today().slice(0, 7);
  const newEmployee = async () =>
    (await m.ok(m.admin.post("/employees", { name: "Test Person" }))).id as string;
  const money = (amount: string) => ({
    id: randomUUID(),
    date: today(),
    amount,
    method: "CASH",
    accountId: m.cash,
  });
  async function capital(date: string) {
    const id = randomUUID();
    const body = { id, type: "CAPITAL", date, title: "Test", amount: "10", accountId: m.cash };
    await m.ok(m.admin.post("/accounts/entries", body));
    return id;
  }
  const approve = (id: string) => m.admin.post(`/accounts/entries/${id}/approve`);

  it("books a voucher once, however often it is approved", async () => {
    const id = await capital(today());
    expect(tally(await atOnce(12, () => approve(id)))).toEqual({ ok: 1, WRONG_STATUS: 11 });
    expect(await prisma.journalEntry.count({ where: { sourceId: id } })).toBe(1);
  });

  it("gives an employee one salary for a month", async () => {
    const employeeId = await newEmployee();
    const answers = await atOnce(8, () =>
      m.accounts.post("/salaries", { id: randomUUID(), employeeId, month, payable: "9000" }),
    );
    expect(tally(answers)).toEqual({ ok: 1, SALARY_EXISTS: 7 });
  });

  it("pays no more than the salary, and saves a payment that is sent again once", async () => {
    const employeeId = await newEmployee();
    const id = randomUUID();
    await m.ok(m.accounts.post("/salaries", { id, employeeId, month, payable: "9000" }));
    await m.ok(m.accounts.post(`/salaries/${id}/post`));
    const same = money("1000");
    const again = await atOnce(8, () => m.accounts.post(`/salaries/${id}/pay`, same));
    expect(tally(again)).toEqual({ ok: 8 });
    const parts = await atOnce(6, () => m.accounts.post(`/salaries/${id}/pay`, money("4000")));
    expect(tally(parts)).toEqual({ ok: 2, EXCEEDS_DUE: 4 });
    expect(await m.ok(m.accounts.get(`/salaries/${id}`))).toMatchObject({ paid: "9000.00", open: "0.00" });
  });

  it("takes an advance off a salary or gives it back, never both", async () => {
    for (let round = 0; round < 5; round += 1) {
      const employeeId = await newEmployee();
      const advance = { ...money("2000"), employeeId };
      await m.ok(m.accounts.post("/salary-payments", advance));
      const id = randomUUID();
      const body = { id, employeeId, month, payable: "9000", advanceUsed: "2000" };
      await m.ok(m.accounts.post("/salaries", body));
      const answers = await Promise.all([
        m.accounts.post(`/salaries/${id}/post`),
        m.admin.post(`/salary-payments/${advance.id}/reverse`, { reason: "At the same time" }),
      ]);
      expect(tally(answers).ok).toBe(1);
    }
  }, 60_000);

  it("lets nothing into a month while it is being closed", async () => {
    const day = addDays(today(), -1);
    const booked = () =>
      prisma.journalEntry.count({ where: { companyId: m.companyId, date: toDate(day) } });
    const ids: string[] = [];
    while (ids.length < 16) ids.push(await capital(day));
    const close = async () => {
      // Somewhere in the middle of them.
      await new Promise((resolve) => setTimeout(resolve, 40));
      await m.ok(m.admin.post("/accounts/closing", { through: day, reason: "Month end" }));
      return booked();
    };
    const [answers, whenClosed] = await Promise.all([
      atOnce(16, (index) => approve(ids[index]!)),
      close(),
    ]);
    const { ok = 0, PERIOD_CLOSED = 0 } = tally(answers);
    expect(ok + PERIOD_CLOSED).toBe(16);
    expect([await booked(), whenClosed]).toEqual([ok, ok]);
    expect(tally([await approve(await capital(day))])).toEqual({ PERIOD_CLOSED: 1 });
    await m.ok(m.admin.post("/accounts/closing", { through: null, reason: "Test is over" }));
  });
});

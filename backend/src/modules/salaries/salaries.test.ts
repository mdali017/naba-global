import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { today } from "../../lib/dates.js";
import { signInAs } from "../../testing/client.js";
import { createTestCompany } from "../../testing/fixtures.js";
import { createMarket, type Market } from "../../testing/market.js";

let m: Market;
beforeAll(async () => {
  m = await createMarket("Salaries");
});
afterAll(() => m.expectBooksToAgree());

const month = today().slice(0, 7);
const codeOf = (res: { body: { error?: { code: string } } }) => res.body.error?.code;
const newEmployee = async (name: string) =>
  (await m.ok(m.admin.post("/employees", { name }))).id as string;
const salary = (employeeId: string, payable: string, extra: object = {}) => ({
  id: randomUUID(),
  employeeId,
  month,
  payable,
  ...extra,
});
const money = (amount: string) => ({
  id: randomUUID(),
  date: today(),
  amount,
  method: "CASH",
  accountId: m.cash,
});
async function balances() {
  const chart: { systemKey: string; balance: string }[] = await m.ok(m.admin.get("/accounts/chart"));
  const of = (key: string) => Number(chart.find((row) => row.systemKey === key)!.balance);
  return {
    expense: of("salaries"),
    toPay: of("salariesPayable"),
    advances: of("employeeAdvances"),
    cash: of("cash"),
  };
}
async function posted(employeeId: string, payable: string, extra: object = {}) {
  const body = salary(employeeId, payable, extra);
  await m.ok(m.accounts.post("/salaries", body));
  await m.ok(m.accounts.post(`/salaries/${body.id}/post`));
  return body.id;
}

describe("salaries", () => {
  it("are an expense once, and are paid in parts after the advance is taken off", async () => {
    const employeeId = await newEmployee("Rahim Test");
    const start = await balances();
    await m.ok(m.accounts.post("/salary-payments", { ...money("2000"), employeeId }));
    const id = await posted(employeeId, "20000", { deduction: "1000", advanceUsed: "2000" });
    const change = async () => {
      const now = await balances();
      return Object.fromEntries(
        Object.entries(now).map(([key, value]) => [key, value - start[key as keyof typeof start]]),
      );
    };
    expect(await change()).toEqual({ expense: 19000, toPay: 17000, advances: 0, cash: -2000 });

    const part = money("10000");
    const first = await m.ok(m.accounts.post(`/salaries/${id}/pay`, part));
    // The answer got lost, and the app sends it again.
    expect(await m.ok(m.accounts.post(`/salaries/${id}/pay`, part))).toEqual(first);
    const tooMuch = await m.accounts.post(`/salaries/${id}/pay`, money("7000.01"));
    expect(tooMuch.body.error).toMatchObject({ code: "EXCEEDS_DUE", details: { open: "7000.00" } });
    await m.ok(m.accounts.post(`/salaries/${id}/pay`, money("7000")));
    expect(await change()).toEqual({ expense: 19000, toPay: 0, advances: 0, cash: -19000 });
    expect(await m.ok(m.accounts.get(`/salaries/${id}`))).toMatchObject({
      month,
      toPay: "17000.00",
      paid: "17000.00",
      open: "0.00",
      payments: [{ amount: "10000.00" }, { amount: "7000.00" }],
    });
    expect(codeOf(await m.accounts.post(`/salaries/${id}/pay`, money("0.01")))).toBe("EXCEEDS_DUE");
  });

  it("exist once per employee and month, unless the first one was undone", async () => {
    const employeeId = await newEmployee("Karim Test");
    const id = await posted(employeeId, "15000");
    expect(codeOf(await m.accounts.post("/salaries", salary(employeeId, "15000")))).toBe(
      "SALARY_EXISTS",
    );
    const { id: payout } = await m.ok(m.accounts.post(`/salaries/${id}/pay`, money("5000")));
    const reason = { reason: "Wrong amount" };
    expect((await m.accounts.post(`/salaries/${id}/reverse`, reason)).status).toBe(403);
    expect(codeOf(await m.admin.post(`/salaries/${id}/reverse`, reason))).toBe("HAS_PAYMENTS");
    await m.ok(m.admin.post(`/salary-payments/${payout}/reverse`, reason));
    await m.ok(m.admin.post(`/salaries/${id}/reverse`, reason));
    await posted(employeeId, "16000");
    // Someone who left keeps the history.
    await m.ok(m.admin.patch(`/employees/${employeeId}`, { name: "Karim Test", isActive: false }));
    const list = await m.accounts.get(`/salaries?employeeId=${employeeId}`);
    expect(list.body.data.map((row: { status: string }) => row.status).sort()).toEqual([
      "POSTED",
      "REVERSED",
    ]);
  });

  it("take off no more advance than there is, and keep a used one", async () => {
    const employeeId = await newEmployee("Salma Test");
    const advance = await m.ok(m.accounts.post("/salary-payments", { ...money("3000"), employeeId }));
    const res = await m.accounts.post("/salaries", salary(employeeId, "9000", { advanceUsed: "3000.01" }));
    expect(res.body.error).toMatchObject({
      code: "EXCEEDS_ADVANCE",
      details: { available: "3000.00" },
    });
    for (const extra of [{ deduction: "9000" }, { deduction: "7000", advanceUsed: "2500" }, { month: "2999-01" }]) {
      expect((await m.accounts.post("/salaries", salary(employeeId, "9000", extra))).status).toBe(422);
    }
    const id = await posted(employeeId, "9000", { advanceUsed: "3000" });
    const path = `/salary-payments/${advance.id}/reverse`;
    expect(codeOf(await m.admin.post(path, { reason: "Mistake" }))).toBe("DEPENDS_ON_LATER");
    await m.ok(m.admin.post(`/salaries/${id}/reverse`, { reason: "Mistake" }));
    await m.ok(m.admin.post(path, { reason: "Mistake" }));
    const people = await m.ok(m.accounts.get("/salaries/people"));
    expect(people.find((row: { id: string }) => row.id === employeeId).advance).toBe("0.00");
  });

  it("are only for those who may see them, in their own company", async () => {
    const id = await posted(await newEmployee("Nadia Test"), "12000");
    for (const client of [m.sales, m.store]) {
      expect((await client.get("/salaries")).status).toBe(403);
      expect((await client.get("/salary-payments")).status).toBe(403);
      expect((await client.post(`/salaries/${id}/pay`, money("1"))).status).toBe(403);
    }
    const stranger = await signInAs((await createTestCompany("Salaries 2")).admin.email);
    expect((await stranger.get(`/salaries/${id}`)).status).toBe(404);
    expect((await stranger.post(`/salaries/${id}/pay`, money("1"))).status).toBe(404);
    const foreign = salary(await newEmployee("Other Test"), "1");
    expect((await stranger.post("/salaries", foreign)).status).toBe(422);
  });

  it("adds a salary directly as posted with an optional immediate payment", async () => {
    const emp = await newEmployee("Direct Salary Emp");
    const before = await balances();
    const id = randomUUID();
    const created = await m.ok(
      m.accounts.post("/salaries/direct", {
        ...salary(emp, "5000", { id }),
        payment: { date: today(), amount: "2000", method: "CASH", accountId: m.cash },
      }),
    );
    expect(created.id).toBe(id);

    const detail = await m.ok(m.accounts.get(`/salaries/${id}`));
    expect(detail).toMatchObject({
      status: "POSTED",
      toPay: "5000.00",
      paid: "2000.00",
      open: "3000.00",
    });
    expect(detail.payments).toHaveLength(1);

    const after = await balances();
    expect(after.expense - before.expense).toBe(5000);
    expect(after.toPay - before.toPay).toBe(3000);
    expect(before.cash - after.cash).toBe(2000);

    // Rejects paying more than toPay
    const bad = await m.accounts.post("/salaries/direct", {
      ...salary(await newEmployee("Overpay Emp"), "1000"),
      payment: { date: today(), amount: "1001", method: "CASH", accountId: m.cash },
    });
    expect(bad.status).toBe(409);

    // Sales role lacks salaryPayments permissions
    expect((await m.sales.post("/salaries/direct", salary(emp, "1000"))).status).toBe(403);
  });
});

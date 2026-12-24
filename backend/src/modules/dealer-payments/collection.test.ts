import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, today } from "../../lib/dates.js";
import { prisma } from "../../lib/prisma.js";
import { closePrinter } from "../../services/print/pdf.service.js";
import { signInAs } from "../../testing/client.js";
import { createTestCompany } from "../../testing/fixtures.js";
import { createMarket, type Market } from "../../testing/market.js";
import { readRows } from "../../testing/sheets.js";

let m: Market;
let item: Awaited<ReturnType<Market["goods"]>>;
let stranger: Awaited<ReturnType<typeof signInAs>>;
beforeAll(async () => {
  m = await createMarket("Collection");
  item = await m.goods("100", { stock: "5000", cost: "60" });
  stranger = await signInAs((await createTestCompany("Collection 2")).admin.email);
});
afterAll(async () => {
  await closePrinter();
  await m.expectBooksToAgree();
  const { items, books } = await m.expectDuesToAgree();
  expect(items).toEqual(books);
});

const codeOf = (res: { body: { error?: { code: string } } }) => res.body.error?.code;
const cheque = (dealerId: string, amount: string) =>
  m.paymentBody(dealerId, amount, { method: "CHEQUE", accountId: m.bank, reference: "CHQ-1" });

describe("the SRD example of module 10", () => {
  it("10,000 + 50,000 - 20,000 - 5,000 = 35,000, and a pending cheque changes nothing", async () => {
    const dealerId = await m.dealer({ openingBalance: "10000" });
    const invoice = await m.invoice(dealerId, [m.sell(item, "500")]);
    await m.pay(dealerId, "20000");
    await m.sendBack(invoice, [{ good: "50" }]);
    expect(await m.balance(dealerId)).toBe("35000.00");

    const body = cheque(dealerId, "15000");
    await m.ok(m.accounts.post("/payments", body));
    await m.ok(m.accounts.post(`/payments/${body.id}/post`));
    expect(await m.balance(dealerId)).toBe("35000.00");
    expect(await m.receivable(dealerId)).toMatchObject({
      due: "35000.00",
      pendingCheques: "15000.00",
    });

    await m.ok(m.accounts.post(`/payments/${body.id}/clear`, { date: today() }));
    expect(await m.balance(dealerId)).toBe("20000.00");
    // The bank takes it back after all.
    expect((await m.accounts.post(`/payments/${body.id}/bounce`, { reason: "No money" })).status).toBe(403);
    await m.ok(m.admin.post(`/payments/${body.id}/bounce`, { reason: "No money" }));
    expect(await m.balance(dealerId)).toBe("35000.00");
    expect((await m.ok(m.admin.get(`/payments/${body.id}`))).status).toBe("BOUNCED");
  });
});

describe("payments", () => {
  it("settle the oldest due date first, and keep the rest as an advance for the next invoice", async () => {
    const dealerId = await m.dealer({ openingBalance: "1000", openingDate: addDays(today(), -28) });
    const first = await m.invoice(dealerId, [m.sell(item, "10")], { paymentDays: 20 });
    const second = await m.invoice(dealerId, [m.sell(item, "10")], { paymentDays: 5 });
    const id = await m.pay(dealerId, "2500");
    const open = async (invoice: { id: string }) =>
      (await m.ok(m.admin.get(`/invoices/${invoice.id}`))).open;
    // The balance from before, then the invoice that is due in 5 days, then the other one.
    expect([await open(first), await open(second)]).toEqual(["500.00", "0.00"]);
    expect((await m.ok(m.admin.get(`/payments/${id}`))).allocations).toMatchObject([
      { target: "OPENING", amount: "1000.00" },
      { number: second.number, amount: "1000.00" },
      { number: first.number, amount: "500.00" },
    ]);

    await m.pay(dealerId, "1300");
    expect(await m.receivable(dealerId)).toMatchObject({ due: "0.00", advance: "800.00" });
    expect(await m.balance(dealerId)).toBe("-800.00");
    const third = await m.invoice(dealerId, [m.sell(item, "10")]);
    // The advance is used at once, and lowers what they owe only once.
    expect(third).toMatchObject({ total: "1000.00", paid: "800.00", open: "200.00" });
    expect(await m.balance(dealerId)).toBe("200.00");
  });

  it("can be matched by hand, but not with more than is open", async () => {
    const dealerId = await m.dealer();
    const first = await m.invoice(dealerId, [m.sell(item, "10")]);
    const second = await m.invoice(dealerId, [m.sell(item, "10")]);
    const allocate = (invoice: { id: string }, amount: string) => ({
      allocations: [{ target: "INVOICE", targetId: invoice.id, amount }],
    });
    const body = m.paymentBody(dealerId, "1500");
    await m.ok(m.accounts.post("/payments", body));
    const post = (input: object) => m.accounts.post(`/payments/${body.id}/post`, input);
    expect(codeOf(await post(allocate(second, "1000.01")))).toBe("EXCEEDS_DUE");
    await m.ok(post(allocate(second, "1000")));
    expect(await m.receivable(dealerId)).toMatchObject({
      due: "1000.00",
      advance: "500.00",
      debts: [{ number: first.number, open: "1000.00" }],
    });

    await m.ok(m.accounts.post(`/receivables/${dealerId}/settle`));
    expect(await m.receivable(dealerId)).toMatchObject({ due: "500.00", advance: "0.00" });
    expect(codeOf(await m.accounts.post(`/receivables/${dealerId}/settle`))).toBe("EXCEEDS_DUE");

    // Reversing it opens everything it had settled, the advance included.
    await m.ok(m.admin.post(`/payments/${body.id}/reverse`, { reason: "Wrong dealer" }));
    expect(await m.receivable(dealerId)).toMatchObject({ due: "2000.00", advance: "0.00" });
    expect(codeOf(await m.admin.post(`/payments/${body.id}/reverse`, { reason: "Again" }))).toBe("WRONG_STATUS");
  });

  it("are claims until accounts has checked them, and are saved once", async () => {
    const dealerId = await m.dealer({ openingBalance: "500" });
    const body = m.paymentBody(dealerId, "200");
    const first = await m.ok(m.accounts.post("/payments", body));
    expect(await m.ok(m.accounts.post("/payments", body))).toEqual(first);
    expect(await m.balance(dealerId)).toBe("500.00");
    expect((await m.sales.post(`/payments/${body.id}/post`)).status).toBe(403);
    expect((await m.sales.post("/payments", m.paymentBody(dealerId, "1"))).status).toBe(422);
    await m.ok(m.accounts.post(`/payments/${body.id}/reject`, { reason: "Not received" }));
    expect(codeOf(await m.accounts.post(`/payments/${body.id}/post`))).toBe("WRONG_STATUS");
    expect(await m.balance(dealerId)).toBe("500.00");
  });

  it("need the number of a cheque and an account that fits", async () => {
    const dealerId = await m.dealer();
    const send = (extra: object) => m.accounts.post("/payments", m.paymentBody(dealerId, "5", extra));
    expect((await send({ method: "CHEQUE", accountId: m.bank })).status).toBe(422);
    expect((await send({ method: "CHEQUE", reference: "1" })).status).toBe(422);
    expect((await send({ amount: "0" })).status).toBe(422);
    expect((await stranger.post("/payments", m.paymentBody(dealerId, "5"))).status).toBe(422);
  });

  it("bounce without a trace in the books when the cheque never cleared", async () => {
    const dealerId = await m.dealer({ openingBalance: "900" });
    const body = cheque(dealerId, "900");
    await m.ok(m.accounts.post("/payments", body));
    await m.ok(m.accounts.post(`/payments/${body.id}/post`));
    await m.ok(m.accounts.post(`/payments/${body.id}/bounce`, { reason: "No money" }));
    expect(await prisma.journalEntry.count({ where: { sourceId: body.id } })).toBe(0);
    expect(codeOf(await m.accounts.post(`/payments/${body.id}/clear`, { date: today() }))).toBe("WRONG_STATUS");
  });

  it("keep an opening balance from being changed once it is settled in part", async () => {
    const dealerId = await m.dealer({ openingBalance: "900" });
    await m.pay(dealerId, "100");
    const change = { amount: "50", date: today(), reason: "Typing mistake" };
    expect(codeOf(await m.admin.post(`/dealers/${dealerId}/opening-balance`, change))).toBe("HAS_ALLOCATIONS");
  });
});

describe("goods that come back", () => {
  it("take back sales, VAT and cost, and only good ones can be sold again", async () => {
    const goods = await m.goods("100", { stock: "20", cost: "60" });
    const dealerId = await m.dealer();
    const invoice = await m.invoice(dealerId, [m.sell(goods, "10")]);
    const losses = Number(await m.balanceOf("stockLosses"));
    const id = await m.sendBack(invoice, [{ good: "3", damaged: "1" }]);
    expect(await m.stockOf(goods.id)).toEqual(["13.0000", "780.00"]);
    expect(Number(await m.balanceOf("stockLosses")) - losses).toBe(60);
    expect(await m.balance(dealerId)).toBe("600.00");
    expect(await m.ok(m.admin.get(`/invoices/${invoice.id}`))).toMatchObject({
      credited: "400.00",
      paid: "0.00",
      open: "600.00",
      lines: [{ returned: "4.0000", returnable: "6.0000" }],
    });

    await m.ok(m.admin.post(`/sales-returns/${id}/reverse`, { reason: "Wrong invoice" }));
    expect(await m.stockOf(goods.id)).toEqual(["10.0000", "600.00"]);
    expect(await m.balance(dealerId)).toBe("1000.00");
  });

  it("are an advance when the invoice was paid, which can be given back once", async () => {
    const dealerId = await m.dealer();
    const invoice = await m.invoice(dealerId, [m.sell(item, "10")]);
    await m.pay(dealerId, "1000");
    const note = await m.sendBack(invoice, [{ good: "4" }]);
    expect(await m.receivable(dealerId)).toMatchObject({ due: "0.00", advance: "400.00" });

    const refund = (amount: string) => ({
      id: randomUUID(),
      dealerId,
      date: today(),
      amount,
      method: "CASH",
      accountId: m.cash,
      reason: "Goods came back",
    });
    const tooMuch = refund("400.01");
    await m.ok(m.accounts.post("/refunds", tooMuch));
    const refused = await m.accounts.post(`/refunds/${tooMuch.id}/post`);
    expect(refused.body.error).toMatchObject({
      code: "EXCEEDS_ADVANCE",
      details: { available: "400.00" },
    });
    const right = refund("400");
    await m.ok(m.accounts.post("/refunds", right));
    await m.ok(m.accounts.post(`/refunds/${right.id}/post`));
    expect(await m.receivable(dealerId)).toMatchObject({ balance: "0.00", advance: "0.00" });
    expect(codeOf(await m.admin.post(`/sales-returns/${note}/reverse`, { reason: "Oops" }))).toBe("HAS_REFUND");

    await m.ok(m.admin.post(`/refunds/${right.id}/reverse`, { reason: "Not collected" }));
    expect((await m.receivable(dealerId)).advance).toBe("400.00");
    await m.ok(m.admin.post(`/sales-returns/${note}/reverse`, { reason: "Oops" }));
    expect(await m.balance(dealerId)).toBe("0.00");
  });
});

describe("discount, VAT and commission together", () => {
  it("agree on the invoice, after a partial return, in the books and in the commission", async () => {
    const dealerId = await m.dealer();
    const goods = await m.goods("100", { stock: "100", cost: "60" });
    await prisma.item.update({ where: { id: goods.id }, data: { taxCode: "T15" } });
    await m.settings({ vatEnabled: true, discountEnabled: true, commissionEnabled: true });
    const since = addDays(today(), -10);
    const rate = { code: "T15", name: "Test rate", rate: "15", effectiveFrom: since };
    await m.ok(m.admin.post("/pricing/tax-rates", rate));
    await m.ok(
      m.admin.post("/pricing/discount-rules", {
        name: "Ten percent",
        target: "LINE",
        kind: "PERCENT",
        value: "10",
        dealerId,
        startsOn: since,
      }),
    );
    const rule = {
      name: "Five percent of sales",
      dealerId,
      period: "INVOICE",
      basis: "NET_SALES",
      kind: "PERCENT",
      value: "5",
      startsOn: since,
    };
    const { id: ruleId } = await m.ok(m.admin.post("/pricing/commission-rules", rule));

    const before = { sales: await m.balanceOf("sales"), tax: await m.balanceOf("outputTax") };
    const invoice = await m.invoice(dealerId, [m.sell(goods, "10")]);
    // 1000 - 10% = 900, and 15% VAT on that.
    expect(invoice).toMatchObject({
      grossAmount: "1000.00",
      discountAmount: "100.00",
      netAmount: "900.00",
      taxAmount: "135.00",
      total: "1035.00",
    });
    const changed = async (account: "sales" | "outputTax", start: string) =>
      Number(start) - Number(await m.balanceOf(account));
    expect(await changed("sales", before.sales)).toBe(1000);
    expect(await changed("outputTax", before.tax)).toBe(135);

    const workOut = () => m.ok(m.admin.post("/commissions/work-out"));
    expect(await workOut()).toEqual({ count: 1, amount: "45.00" });
    expect(await workOut()).toEqual({ count: 0, amount: "0.00" });

    // 4 of 10 come back: 360 and 54 VAT. The commission on them is taken back as well.
    await m.sendBack(invoice, [{ good: "4" }]);
    expect(await m.balance(dealerId)).toBe("621.00");
    expect(await changed("outputTax", before.tax)).toBe(81);
    expect(await workOut()).toEqual({ count: 1, amount: "-18.00" });

    const rows = (await m.admin.get(`/commissions?dealerId=${dealerId}&order=asc`)).body.data;
    expect(rows).toMatchObject([
      { amount: "45.00", basisAmount: "900.00", sourceLabel: invoice.number, status: "ACCRUED" },
      { amount: "-18.00", basisAmount: "540.00", round: 2 },
    ]);
    const act = (id: string, step: string, body = {}) => m.admin.post(`/commissions/${id}/${step}`, body);
    expect(codeOf(await act(rows[0].id, "credit"))).toBe("WRONG_STATUS");
    for (const { id } of rows) {
      for (const step of ["review", "approve", "credit"]) await m.ok(act(id, step));
    }
    expect(codeOf(await act(rows[0].id, "credit"))).toBe("WRONG_STATUS");
    const cashOut = { date: today(), method: "CASH", accountId: m.cash };
    expect(codeOf(await act(rows[0].id, "pay", cashOut))).toBe("WRONG_STATUS");
    // 621 - 45 + 18, and only the 27 that is left is an expense.
    expect(await m.balance(dealerId)).toBe("594.00");
    expect(await m.balanceOf("commissions")).toBe("27.00");
    expect(await m.balanceOf("commissionsPayable")).toBe("0.00");

    // A rule that was used keeps its terms.
    const other = await m.admin.patch(`/pricing/commission-rules/${ruleId}`, { ...rule, value: "6" });
    expect(codeOf(other)).toBe("IN_USE");
    for (const { id } of rows) await m.ok(act(id, "reverse", { reason: "Start again" }));
    expect(await m.balance(dealerId)).toBe("621.00");
    expect(await m.balanceOf("commissions")).toBe("0.00");
    expect(await workOut()).toEqual({ count: 1, amount: "27.00" });
    await m.ok(
      m.admin.patch(`/pricing/commission-rules/${ruleId}`, { ...rule, isActive: false }),
    );
    await m.settings({});
  });

  it("counts only what was collected, and a target only when it is reached", async () => {
    const dealerId = await m.dealer();
    await m.settings({ commissionEnabled: true });
    const lastMonth = addDays(`${today().slice(0, 7)}-01`, -1);
    const base = { dealerId, startsOn: addDays(today(), -400) };
    const collected = { ...base, name: "Of what is paid", period: "INVOICE", basis: "COLLECTED", kind: "PERCENT", value: "10" };
    const target = { ...base, name: "Monthly target", period: "MONTH", basis: "NET_SALES", kind: "AMOUNT", value: "500", minAmount: "2000" };
    await m.ok(m.admin.post("/pricing/commission-rules", collected));
    await m.ok(m.admin.post("/pricing/commission-rules", target));

    const goods = await m.goods("100", { stock: "0" });
    await prisma.item.update({ where: { id: goods.id }, data: { defaultCost: "60" } });
    const opening = {
      id: randomUUID(),
      type: "OPENING",
      date: addDays(lastMonth, -1),
      reason: "Stock from before",
      lines: [{ itemId: goods.id, quantity: "100", unitCost: "60" }],
    };
    await m.ok(m.admin.post("/inventory/adjustments", opening));
    await m.ok(m.admin.post(`/inventory/adjustments/${opening.id}/submit`));
    await m.ok(m.admin.post(`/inventory/adjustments/${opening.id}/approve`));
    const sellLastMonth = async (quantity: string) => {
      const order = await m.order(dealerId, [m.sell(goods, quantity)], { date: lastMonth });
      return m.deliver(order, [quantity], { date: lastMonth });
    };
    await sellLastMonth("15");
    const workOut = () => m.ok(m.admin.post("/commissions/work-out"));
    expect(await workOut()).toEqual({ count: 0, amount: "0.00" });
    // 500 more reaches the target of 2000. Half of the first invoice is paid: 10% of 750.
    await sellLastMonth("5");
    await m.pay(dealerId, "750");
    expect(await workOut()).toEqual({ count: 2, amount: "575.00" });
    await m.settings({});
    expect(codeOf(await m.admin.post("/commissions/work-out"))).toBe("SWITCHED_OFF");
  });
});

describe("the due list and the statement", () => {
  it("sorts what is open by age, apart from advances", async () => {
    const late = (days: number) => ({
      creditDays: 0,
      openingBalance: "100",
      openingDate: addDays(today(), -days),
    });
    const name = `Aged ${randomUUID().slice(0, 6)}`;
    for (const days of [0, 1, 30, 31, 60, 61, 90, 91]) await m.dealer({ ...late(days), name });
    await m.dealer({ name, openingBalance: "-40" });
    const { data, meta } = (await m.accounts.get(`/receivables?search=${encodeURIComponent(name)}`)).body;
    expect(data).toHaveLength(9);
    expect(meta.totals).toEqual({
      due: "800.00",
      overdue: "700.00",
      advance: "40.00",
      pendingCheques: "0.00",
      current: "100.00",
      days30: "200.00",
      days60: "200.00",
      days90: "200.00",
      older: "100.00",
    });
    const overdue = await m.accounts.get(`/receivables?state=overdue&search=${encodeURIComponent(name)}`);
    expect(overdue.body.data).toHaveLength(7);
    const foreign = (await stranger.get("/receivables")).body;
    expect(foreign).toMatchObject({ data: [], meta: { totals: { due: "0.00" } } });
  });

  it("reminds of dealers to call until it is done", async () => {
    const dealerId = await m.dealer({ openingBalance: "100" });
    const add = (nextDate: string) =>
      m.ok(m.accounts.post(`/receivables/${dealerId}/follow-ups`, { note: "Promised to pay", nextDate }));
    const { id } = await add(today());
    await add(addDays(today(), 3));
    const dueNow = async () => (await m.accounts.get("/receivables")).body.meta.followUpsDue;
    expect(await dueNow()).toBe(1);
    expect((await stranger.post(`/receivables/follow-ups/${id}/done`)).status).toBe(404);
    await m.ok(m.accounts.post(`/receivables/follow-ups/${id}/done`));
    expect(await dueNow()).toBe(0);
  });

  it("starts and ends with the balance in the books, without moves inside the account", async () => {
    const dealerId = await m.dealer({ openingBalance: "1000", openingDate: addDays(today(), -5) });
    await m.pay(dealerId, "1500");
    await m.invoice(dealerId, [m.sell(item, "10")]);
    const path = `/receivables/${dealerId}/statement`;
    const statement = await m.ok(m.accounts.get(`${path}?from=${today()}&to=${today()}`));
    expect(statement).toMatchObject({
      opening: "1000.00",
      debit: "1000.00",
      credit: "1500.00",
      closing: "500.00",
      rows: [
        { type: "receipt", credit: "1500.00", balance: "-500.00" },
        { type: "invoice", debit: "1000.00", balance: "500.00" },
      ],
    });
    expect(await m.balance(dealerId)).toBe("500.00");

    const sheet = await m.accounts.download(`${path}/export?from=${today()}&to=${today()}&language=bn`);
    const rows = await readRows(sheet.body);
    expect(rows.at(-1)).toContain(500);
    expect((await m.sales.get(`${path}?from=${today()}&to=${today()}`)).status).toBe(404);
  });
});

describe("printed documents", () => {
  it("are PDFs in both languages, for people of this company only", async () => {
    await m.ok(m.admin.patch("/settings/profile", {
      name: "Collection",
      address: "Example Road, Dhaka",
      bin: "000111222-0101",
      financialYearStart: 7,
      invoiceTerms: "Pay in time.\n<b>No code</b>",
    }));
    const dealerId = await m.dealer({ name: "ক্ষুদ্র <script>alert(1)</script> ট্রেডার্স" });
    const invoice = await m.invoice(dealerId, [m.sell(item, "10")]);
    const payment = await m.pay(dealerId, "500");
    const note = await m.sendBack(invoice, [{ good: "1" }]);
    const range = `from=${today()}&to=${today()}`;
    const paths = [
      `/invoices/${invoice.id}/pdf?`,
      `/deliveries/${invoice.delivery.id}/pdf?`,
      `/payments/${payment}/pdf?`,
      `/sales-returns/${note}/pdf?`,
      `/receivables/${dealerId}/statement/pdf?${range}&`,
    ];
    for (const path of paths) {
      for (const language of ["en", "bn"]) {
        const res = await m.admin.download(`${path}language=${language}`);
        expect(res.status, path).toBe(200);
        expect(res.headers["content-type"]).toBe("application/pdf");
        expect(res.body.subarray(0, 5).toString(), path).toBe("%PDF-");
      }
      expect((await stranger.get(`${path}language=en`)).status, path).toBe(404);
    }
    // An invoice without VAT has no VAT form.
    expect(codeOf(await m.admin.get(`/invoices/${invoice.id}/mushak`))).toBe("SWITCHED_OFF");
  }, 60_000);
});

describe("the database", () => {
  it("refuses to change checked payments, allocations and commissions by hand", async () => {
    const dealerId = await m.dealer({ openingBalance: "100" });
    const id = await m.pay(dealerId, "60");
    await expect(
      prisma.dealerPayment.updateMany({ where: { id }, data: { amount: "1" } }),
    ).rejects.toThrow("checked payment");
    await expect(
      prisma.dealerAllocation.updateMany({ where: { sourceId: id }, data: { amount: "1" } }),
    ).rejects.toThrow("allocation");
    await expect(prisma.dealerAllocation.deleteMany({ where: { sourceId: id } })).rejects.toThrow();
  });
});

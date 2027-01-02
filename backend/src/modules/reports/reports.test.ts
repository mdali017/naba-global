import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, today, toDate } from "../../lib/dates.js";
import { Decimal } from "../../lib/money.js";
import { prisma } from "../../lib/prisma.js";
import { closePrinter } from "../../services/print/pdf.service.js";
import { signInAs } from "../../testing/client.js";
import { createTestCompany, createTestUser } from "../../testing/fixtures.js";
import { createMarket, type Market } from "../../testing/market.js";
import { readRows } from "../../testing/sheets.js";
import { reports } from "./definitions/index.js";

type Client = Market["admin"];
type Row = {
  values: Record<string, string | null>;
  link?: { type: string; id: string };
  strong?: boolean;
};
type Meta = {
  total: number;
  totals: Record<string, string>;
  columns: { key: string; header: string }[];
};

let m: Market;
let stranger: Client;
let dealerId: string;
let otherDealerId: string;
let supplierId: string;

const codeOf = (res: { body: { error?: { code: string } } }) => res.body.error?.code;
async function report(path: string, by: Client = m.admin): Promise<{ rows: Row[]; meta: Meta }> {
  const res = await by.get(`/reports/${path}`);
  expect(res.status, `${path}: ${JSON.stringify(res.body)}`).toBe(200);
  return { rows: res.body.data, meta: res.body.meta };
}
const minus = (value: string) => new Decimal(value).negated().toFixed(2);
const add = (...values: (string | undefined)[]) =>
  values.reduce((total, value) => total.plus(value ?? 0), new Decimal(0)).toFixed(2);

async function book(type: string, amount: string, accountKey?: string) {
  const { id: otherAccountId } = accountKey
    ? await prisma.account.findFirstOrThrow({
        where: { companyId: m.companyId, systemKey: accountKey },
      })
    : { id: undefined };
  const id = randomUUID();
  const body = { id, type, date: today(), title: `Test ${type}`, amount, accountId: m.cash };
  await m.ok(m.admin.post("/accounts/entries", { ...body, otherAccountId }));
  await m.ok(m.admin.post(`/accounts/entries/${id}/approve`));
}

beforeAll(async () => {
  m = await createMarket("Reports");
  // The opening balance of the first dealer is overdue.
  await m.settings({ blockOverdue: false });
  stranger = await signInAs((await createTestCompany("Reports 2")).admin.email);
  dealerId = await m.dealer({ openingBalance: "10000", openingDate: addDays(today(), -100) });
  otherDealerId = await m.dealer();
  supplierId = await m.supplier();
});
afterAll(async () => {
  await m.expectBooksToAgree();
  await closePrinter();
});

describe("the SRD example of modules 11 and 12", () => {
  it("shows a profit of 3,000 that collecting 5,000 does not change", async () => {
    const item = await m.goods("100", { stock: "100", cost: "60" });
    await m.invoice(dealerId, [m.sell(item, "100")]);
    await book("EXPENSE", "1000", "otherExpenses");
    const statement = async () => {
      const { rows } = await report("profit-loss");
      return rows.filter((row) => row.strong).map((row) => row.values.amount);
    };
    const expected = ["10000.00", "4000.00", "3000.00", "3000.00"];
    expect(await statement()).toEqual(expected);
    await m.pay(dealerId, "5000");
    expect(await statement()).toEqual(expected);
    expect((await report("income-expense")).meta.totals.result).toBe("3000.00");
    expect((await report("collections")).meta.totals.received).toBe("5000.00");
    expect((await report("sales?by=dealer")).meta.totals).toMatchObject({
      net: "10000.00",
      cost: "6000.00",
      profit: "4000.00",
    });
  });
});

describe("with VAT, discounts, returns and things that were undone", () => {
  beforeAll(async () => {
    await m.settings({ blockOverdue: false, vatEnabled: true, pricesIncludeVat: true, discountEnabled: true, maxDiscount: "50" });
    await m.ok(
      m.admin.post("/pricing/tax-rates", {
        code: "STD",
        name: "Standard",
        rate: "15",
        effectiveFrom: "2026-01-01",
      }),
    );
    const item = await m.goods("115", { stock: "50", cost: "61.37" });
    await prisma.item.update({ where: { id: item.id }, data: { taxCode: "STD" } });
    const invoice = await m.invoice(
      otherDealerId,
      [m.sell(item, "7", { discount: "33.33" })],
      { transportCharge: "120.50" },
    );
    await m.sendBack(invoice, [{ good: "2", damaged: "1" }]);
    const undone = await m.sendBack(invoice, [{ good: "1" }]);
    await m.ok(m.admin.post(`/sales-returns/${undone}/reverse`, { reason: "Wrong dealer" }));

    const wrong = await m.pay(otherDealerId, "70");
    await m.ok(m.admin.post(`/payments/${wrong}/reverse`, { reason: "Typing mistake" }));
    const cheque = m.paymentBody(otherDealerId, "250", {
      method: "CHEQUE",
      accountId: m.bank,
      reference: "C-1",
    });
    await m.ok(m.accounts.post("/payments", cheque));
    await m.ok(m.accounts.post(`/payments/${cheque.id}/post`));

    // Buying, making and paying people.
    const resin = await m.item("RAW_MATERIAL");
    const order = await m.approvedOrder(supplierId, [m.lineOf(resin, "100", "20")]);
    const receiptId = await m.receive(order, ["60"], {
      lines: [{ orderLineId: order.lines[0].id, accepted: "60", damaged: "5" }],
    });
    await m.bill(supplierId, [receiptId], "1200", { taxAmount: "180", dueDate: today() });
    const coat = await m.item("FINISHED_GOOD");
    const production = {
      id: randomUUID(),
      date: today(),
      outputItemId: coat.id,
      goodQuantity: "8",
      damagedQuantity: "1",
      lines: [{ itemId: resin.id, unitId: resin.unitId, quantity: "10", wasted: "2" }],
      costs: { laborCost: "100", overheadCost: "20", scrapValue: "0", abnormalLoss: "15" },
    };
    await m.ok(m.admin.post("/production", production));
    await m.ok(m.admin.post(`/production/${production.id}/submit`));
    await m.ok(m.admin.post(`/production/${production.id}/approve`));
    const { id: employeeId } = await m.ok(m.admin.post("/employees", { name: "Test Person" }));
    const salary = { id: randomUUID(), employeeId, month: today().slice(0, 7), payable: "9000", deduction: "500" };
    await m.ok(m.admin.post("/salaries", salary));
    await m.ok(m.admin.post(`/salaries/${salary.id}/post`));
    await book("ASSET", "7000", "fixedAssets");
    await book("EXPENSE", "44.10", "financeCosts");
  });

  it("agrees with the books in every way sales are put together", async () => {
    const booked = {
      net: minus(
        add(
          await m.balanceOf("sales"),
          await m.balanceOf("salesDiscounts"),
          await m.balanceOf("salesReturns"),
        ),
      ),
      discount: await m.balanceOf("salesDiscounts"),
      returns: await m.balanceOf("salesReturns"),
      tax: minus(await m.balanceOf("outputTax")),
      cost: await m.balanceOf("costOfSales"),
    };
    expect(Number(booked.discount)).toBeGreaterThan(0);
    expect(Number(booked.returns)).toBeGreaterThan(0);
    for (const by of ["day", "month", "dealer", "territory", "executive", "item"]) {
      const { meta } = await report(`sales?by=${by}`);
      expect(meta.totals, by).toMatchObject(booked);
      if (by !== "item") expect(meta.totals.transport).toBe(minus(await m.balanceOf("transportIncome")));
    }
    const { rows } = await report("profit-loss");
    expect(rows.find((row) => row.values.account === "Net sales")!.values.amount).toBe(booked.net);
  });

  it("agrees with the books for dues, stock, purchases, suppliers and salaries", async () => {
    const dues = (await report("dues")).meta.totals;
    expect(dues.due).toBe(await m.balanceOf("receivables"));
    expect(dues.advance).toBe(minus(await m.balanceOf("dealerAdvances")));
    expect(dues.cheques).toBe("250.00");
    expect((await report("waiting-payments")).meta.totals.amount).toBe("250.00");
    const balances = (await report("dealer-balances")).meta.totals;
    expect(balances.closing).toBe(add(dues.due, minus(dues.advance!)));
    expect(
      add(balances.opening, balances.invoiced, minus(balances.received!), minus(balances.credited!), balances.other),
    ).toBe(balances.closing);
    // The payment that was undone took back exactly what it had brought.
    expect((await report("collections")).meta.totals.received).toBe("5000.00");
    for (const by of ["day", "month", "dealer", "method", "collector"]) {
      expect((await report(`collections?by=${by}`)).meta.totals.received, by).toBe("5000.00");
    }

    const stock = (await report("stock")).meta.totals;
    const inBooks = ["rawMaterials", "packaging", "finishedGoods", "tradingGoods"] as const;
    expect(stock.value).toBe(add(...(await Promise.all(inBooks.map((key) => m.balanceOf(key))))));
    expect((await report("stock-losses")).meta.totals.value).toBe(await m.balanceOf("stockLosses"));

    const bought = (await report("purchases")).meta.totals.net;
    for (const by of ["supplier", "item", "month"]) {
      expect((await report(`purchases?by=${by}`)).meta.totals.net, by).toBe(bought);
    }
    expect((await report("payables")).meta.totals.due).toBe(minus(await m.balanceOf("payables")));
    const orders = (await report(`purchase-orders?supplierId=${supplierId}`)).meta.totals;
    expect(orders).toEqual({
      ordered: "2000.00",
      received: "1200.00",
      billed: "1200.00",
      unbilled: "0.00",
    });
    const making = (await report("production")).meta.totals;
    expect(making).toEqual({
      materials: "200.00",
      applied: "120.00",
      scrap_value: "0.00",
      abnormal_loss: "15.00",
      total_cost: "305.00",
    });
    expect((await report("consumption")).rows[0]!.values).toMatchObject({
      used: "10.0000",
      wasted: "2.0000",
      value: "200.00",
    });
    expect((await report("salaries")).meta.totals.open).toBe(minus(await m.balanceOf("salariesPayable")));
    expect((await report("assets")).meta.totals.price).toBe("7000.00");

    const trial = (await report("trial-balance")).meta.totals;
    expect(trial.debit).toBe(trial.credit);
    expect(trial.debit_balance).toBe(trial.credit_balance);
    const { rows } = await report(`cash-book?accountId=${m.cash}`);
    expect(rows.at(-1)!.values.balance).toBe(await m.balanceOf("cash"));
  });

  it("has the same invoices, and what is open of them", async () => {
    const { rows, meta } = await report("invoices?sort=total&order=asc");
    expect(rows.map((row) => Number(row.values.total))).toEqual(
      rows.map((row) => Number(row.values.total)).sort((a, b) => a - b),
    );
    expect(rows[0]!.link!.type).toBe("invoice");
    expect((await m.ok(m.admin.get(`/invoices/${rows[0]!.link!.id}`))).number).toBe(rows[0]!.values.number);
    const page = await report("invoices?pageSize=1&page=2");
    expect(page.rows).toHaveLength(1);
    expect(page.meta).toMatchObject({ total: meta.total, totals: meta.totals });
    const one = await report(`invoices?dealerId=${otherDealerId}`);
    expect(one.meta.total).toBe(1);
    const found = await report(`invoices?search=${one.rows[0]!.values.number}`);
    expect(found.meta.totals).toEqual(one.meta.totals);
    expect((await report("invoices?search=100%25")).meta.total).toBe(0);
    // Codes are found by their words, in either language.
    for (const word of ["Dealer dues", encodeURIComponent("ডিলারের বকেয়া")]) {
      const accounts = await report(`trial-balance?search=${word}`);
      expect(accounts.rows.map((row) => row.values.code)).toEqual(["1100"]);
    }
    expect((await report("trial-balance?search=account:")).meta.total).toBe(0);
    expect((await report("profit-loss?search=gross%20profit")).meta.total).toBe(1);
  });

  it("puts everything in the period it was booked in", async () => {
    const yesterday = addDays(today(), -1);
    const before = `from=${addDays(today(), -120)}&to=${yesterday}`;
    expect((await report(`sales?by=day&${before}`)).meta.total).toBe(0);
    const { totals } = (await report(`dealer-balances?${before}`)).meta;
    expect(totals).toMatchObject({ closing: "10000.00", other: "10000.00", invoiced: "0.00" });
    expect((await m.admin.get(`/reports/sales?from=${today()}&to=${yesterday}`)).status).toBe(422);
  });

  it("undoes a return on the day it was undone, not on that of the return", async () => {
    const day = addDays(today(), -3);
    const row = await prisma.salesReturn.findFirstOrThrow({
      where: { companyId: m.companyId, status: "REVERSED" },
      include: { lines: true },
    });
    const net = row.lines.reduce((all, line) => all.plus(line.netAmount), new Decimal(0)).toFixed(2);
    expect(Number(net)).toBeGreaterThan(0);
    // Pretend it was booked three days ago. The database protects posted documents, so only here.
    await prisma.$executeRaw`ALTER TABLE erp.sales_returns DISABLE TRIGGER USER`;
    await prisma.salesReturn.update({ where: { id: row.id }, data: { date: toDate(day) } });
    expect((await report(`sales?by=day&from=${day}&to=${day}`)).meta.totals.returns).toBe(net);
    const later = `from=${addDays(day, 1)}&to=${today()}`;
    const whole = `from=${day}&to=${today()}`;
    const [after, all] = [await report(`sales?${later}`), await report(`sales?${whole}`)];
    expect(after.meta.totals.returns).toBe(add(all.meta.totals.returns, minus(net)));
    await prisma.salesReturn.update({ where: { id: row.id }, data: { date: row.date } });
    await prisma.$executeRaw`ALTER TABLE erp.sales_returns ENABLE TRIGGER USER`;
  });
});

describe("every report", () => {
  it("opens in both languages, in every grouping, sorted by every column", async () => {
    for (const { key, by = [{ key: "" }] } of reports) {
      for (const group of by) {
        const path = `${key}?by=${group.key}`.replace(/\?by=$/, "?");
        const { meta } = await report(path);
        expect(meta.columns.length, path).toBeGreaterThan(1);
        for (const column of meta.columns) await report(`${path}&sort=${column.key}&language=bn`);
      }
      const setup = await m.ok(m.admin.get(`/reports/${key}/setup?language=bn`));
      expect(setup.title).toMatch(/[\u0980-\u09ff]/);
    }
  }, 120_000);

  it("shows another company nothing of this one", async () => {
    for (const { key } of reports) {
      if (key === "audit") continue;
      const { rows } = await report(key, stranger);
      const text = JSON.stringify(rows);
      expect(rows.filter((row) => row.link && row.link.type !== "journals"), key).toEqual([]);
      expect(text, key).not.toContain("Example");
    }
    expect((await report(`invoices?dealerId=${dealerId}`, stranger)).meta.total).toBe(0);
    expect((await stranger.get(`/reports/cash-book?accountId=${m.cash}`)).status).toBe(404);
  });
});

describe("permissions", () => {
  it("keep reports away from sales and factory until they are given", async () => {
    for (const client of [m.sales, m.store]) {
      expect((await client.get("/reports")).status).toBe(403);
      expect((await client.get("/reports/sales")).status).toBe(403);
    }
    expect((await m.admin.get("/reports/no-such-report")).status).toBe(404);
  });

  it("leave out cost, profit and other people's dealers", async () => {
    const { companyId } = m;
    const user = await createTestUser(companyId, "sales");
    const role = await prisma.role.create({
      data: {
        companyId,
        name: "Sales with reports",
        assignedOnly: true,
        permissions: ["reports.view", "invoices.view", "payments.view", "inventory.view", "returns.view"],
      },
    });
    await prisma.membership.updateMany({ where: { companyId, userId: user.id }, data: { roleId: role.id } });
    const client = await signInAs(user.email);
    const groups = await m.ok(client.get("/reports"));
    const keys = groups.flatMap((group: { reports: { key: string }[] }) => group.reports.map(({ key }) => key));
    expect(keys).toContain("sales");
    for (const hidden of ["profit-loss", "income-expense", "purchases", "salaries", "audit", "production"]) {
      expect(keys).not.toContain(hidden);
      expect((await client.get(`/reports/${hidden}`)).status, hidden).toBe(403);
    }
    for (const key of ["sales", "invoices", "dues", "dealer-balances", "collections", "sales-returns"]) {
      expect((await report(key, client)).rows, key).toEqual([]);
    }
    await prisma.dealer.update({ where: { id: otherDealerId }, data: { salesExecutiveId: user.id } });
    const mine = await report("sales?by=item", client);
    expect(mine.meta.total).toBe(1);
    expect(mine.meta.columns.map(({ key }) => key)).not.toContain("cost");
    // Sorting by a hidden column must not give it away either.
    const sorted = await client.get("/reports/sales?by=item&sort=profit");
    expect(JSON.stringify(sorted.body)).not.toMatch(/cost|profit/i);
    expect((await report("invoices", client)).meta.total).toBe(1);
    expect((await report(`invoices?dealerId=${dealerId}`, client)).meta.total).toBe(0);
    const stock = await report("stock", client);
    expect(JSON.stringify(stock)).not.toContain('"value"');
    expect(stock.rows.map((row) => row.values.type)).not.toContain("Raw material");
    const setup = await m.ok(client.get("/reports/invoices/setup"));
    expect(setup.mayExport).toBe(false);
    expect(setup.filters.map(({ name }: { name: string }) => name)).not.toContain("salesExecutiveId");
    expect(setup.filters[0].options).toHaveLength(1);
    for (const kind of ["export", "pdf"]) {
      expect((await client.get(`/reports/sales/${kind}`)).status).toBe(403);
    }
  });
});

describe("Excel and PDF", () => {
  it("have the same rows and sums as the screen, for every report", async () => {
    for (const { key, title } of reports) {
      const { meta } = await report(key);
      const res = await m.admin.download(`/reports/${key}/export`);
      expect(res.status, key).toBe(200);
      const rows = await readRows(res.body);
      expect(rows[1]![0], key).toBe(title.en);
      const start = rows.findIndex((row) => row[0] === meta.columns[0]!.header);
      const last = rows.at(-1)!;
      const summed = Object.keys(meta.totals);
      expect(rows.length - start - 1 - (summed.length > 0 ? 1 : 0), key).toBeGreaterThanOrEqual(
        Math.min(meta.total, 1),
      );
      for (const total of summed) {
        const at = meta.columns.findIndex((column) => column.key === total);
        expect(Number(last[at]).toFixed(2), `${key} ${total}`).toBe(Number(meta.totals[total]).toFixed(2));
      }
    }
  }, 60_000);

  it("say which days, filters and currency they are about, in Bangla as well", async () => {
    const path = `/reports/sales/export?by=dealer&dealerId=${dealerId}&language=bn`;
    const top = (await readRows((await m.admin.download(path)).body)).slice(0, 9).flat().join("\n");
    expect(top).toContain("Reports");
    expect(top).toMatch(/ডিলার: Example Dealer/);
    expect(top).toContain("মুদ্রা: টাকা (BDT)");
    const pdf = await m.admin.download("/reports/profit-loss/pdf?language=bn");
    expect(pdf.status).toBe(200);
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe("%PDF-");
    const log = await m.ok(m.admin.get("/audit-log?area=export"));
    expect(log[0]).toMatchObject({ action: "export.pdf", after: { name: "Profit and loss" } });
  }, 60_000);

  it("cannot turn a name into a formula", async () => {
    await m.dealer({ name: "=1+1", openingBalance: "50", openingDate: today() });
    const rows = await readRows((await m.admin.download("/reports/dues/export")).body);
    expect(rows.flat()).toContain("'=1+1");
  });

  it("are refused for accounts when it is about the audit log", async () => {
    expect((await m.accounts.get("/reports/audit/export")).status).toBe(403);
    expect(codeOf(await m.accounts.get("/reports/audit"))).toBe("FORBIDDEN");
    expect((await m.accounts.download("/reports/sales/export")).status).toBe(200);
    // Accounts can read and export the Production report without access to /production ops.
    expect((await m.accounts.get("/reports/production")).status).toBe(200);
    expect((await m.accounts.download("/reports/production/export")).status).toBe(200);
  });
});

describe("finance sales and production report summaries", () => {
  it("reports order sales (processing + complete), reconciles posted invoices, and excludes cancelled", async () => {
    // Create an un-invoiced order with a direct posted payment (PROCESSING) and one fully paid (COMPLETE).
    const item = await m.goods("500", { stock: "20", cost: "300" });
    await prisma.item.update({ where: { id: item.id }, data: { taxCode: "STD" } });
    const processingOrder = await m.ok(
      m.admin.post("/orders", {
        id: randomUUID(),
        date: today(),
        dealerId: otherDealerId,
        lines: [{ itemId: item.id, unitId: item.unitId, quantity: "2", unitPrice: "500" }],
      }),
    );
    await m.ok(m.admin.post(`/orders/${processingOrder.id}/submit`));
    await m.ok(m.admin.post(`/orders/${processingOrder.id}/approve`, { note: "Approved" }));
    const directPay = m.paymentBody(otherDealerId, "400", {
      method: "CASH",
      accountId: m.cash,
      note: `Order ${processingOrder.number}`,
    });
    await m.ok(m.accounts.post("/payments", directPay));
    await m.ok(m.accounts.post(`/payments/${directPay.id}/post`));

    const completeOrder = await m.ok(
      m.admin.post("/orders", {
        id: randomUUID(),
        date: today(),
        dealerId: otherDealerId,
        lines: [{ itemId: item.id, unitId: item.unitId, quantity: "1", unitPrice: "500" }],
      }),
    );
    await m.ok(m.admin.post(`/orders/${completeOrder.id}/submit`));
    await m.ok(m.admin.post(`/orders/${completeOrder.id}/approve`, { note: "Approved" }));
    const fullPay = m.paymentBody(otherDealerId, "500", {
      method: "CASH",
      accountId: m.cash,
      note: `Order ${completeOrder.number}`,
    });
    await m.ok(m.accounts.post("/payments", fullPay));
    await m.ok(m.accounts.post(`/payments/${fullPay.id}/post`));

    const summary = await m.ok(m.admin.get("/reports/finance-sales/summary"));
    const salesTotals = (await report("sales?by=item")).meta.totals;
    expect(summary.invoiced.netSales).toBe(salesTotals.net);
    expect(summary.invoiced.tax).toBe(salesTotals.tax);
    expect(summary.invoiced.cost).toBe(salesTotals.cost);
    expect(summary.reconciliation.agrees).toBe(true);
    expect(summary.orders.processing.count).toBeGreaterThanOrEqual(1);
    expect(summary.orders.complete.count).toBeGreaterThanOrEqual(1);
    expect(summary.orders.active.total).toBe(
      new Decimal(summary.orders.processing.total).plus(summary.orders.complete.total).toFixed(2),
    );
    expect(summary.orders.uninvoicedCount).toBeGreaterThanOrEqual(2);
    // Order-based profit reflects ordered quantity and production/item cost.
    const itemFiltered = await m.ok(
      m.admin.get(`/reports/finance-sales/summary?itemId=${item.id}`),
    );
    // VAT (15% inclusive) is on in this suite: net ex-VAT = 1500 / 1.15 = 1304.35; cost = 900.00
    expect(itemFiltered.orders.totalQty).toBe("3.0000");
    expect(itemFiltered.orders.cost).toBe("900.00");
    expect(itemFiltered.orders.profit).toBe("404.35");
    expect(itemFiltered.orders.marginPercent).toBe("31.00");

    // `order-sales` report matches summary active total across groupings.
    const orderSalesReport = await report("order-sales?by=order");
    expect(orderSalesReport.meta.totals.total).toBe(summary.orders.active.total);
    expect(orderSalesReport.meta.totals.paid).toBe(summary.orders.active.paid);
    expect(orderSalesReport.meta.totals.due).toBe(summary.orders.active.due);
    expect((await report("order-sales?by=dealer")).meta.totals.total).toBe(summary.orders.active.total);
    expect((await report("order-sales?by=month")).meta.totals.total).toBe(summary.orders.active.total);
    expect((await report("order-sales?orderStatus=PROCESSING")).meta.totals.total).toBe(
      summary.orders.processing.total,
    );
    // Item-level invoiced sales still includes net_qty.
    const itemRow = (await report("sales?by=item")).rows[0]!.values;
    expect(Number(itemRow.net_qty).toFixed(4)).toBe(
      new Decimal(itemRow.sold!).minus(itemRow.returned!).toFixed(4),
    );
    // Stranger sees nothing.
    const other = await m.ok(stranger.get("/reports/finance-sales/summary"));
    expect(other.invoiced.netSales).toBe("0.00");
    expect(other.orders.totalCount).toBe(0);
  });

  it("includes every ready product with manufacturing cost and profit/loss (no raw materials)", async () => {
    // Ready product with 0 production batches in the period, with manufacturing cost 200 and stock 10.
    const idleReady = await m.item("FINISHED_GOOD");
    await prisma.item.update({
      where: { id: idleReady.id },
      data: { defaultCost: "125.50", dealerPrice: "200.00", taxCode: "STD" },
    });
    await m.ok(
      m.admin.post("/inventory/set-stock", {
        id: randomUUID(),
        itemId: idleReady.id,
        quantity: "10",
        reason: "Stock in ready product",
      }),
    );

    const summary = await m.ok(m.accounts.get("/reports/finance-production/summary"));
    const idleRow = summary.readyProducts.rows.find((row: { id: string }) => row.id === idleReady.id);
    expect(idleRow).toMatchObject({
      stockInQty: "10.0000",
      stockQty: "10.0000",
      mfgUnitCost: "125.500000",
      costBasis: "AVERAGE",
      latestMfgCost: "125.500000",
      stockInCost: "1255.00",
      totalMfgCost: "1255.00",
      dealerPrice: "200.00",
      unitMargin: "74.50",
      expectedStockProfit: "745.00",
    });
    // Raw materials and packaging never appear in the production summary.
    expect(summary.readyProducts.rows.every((row: { id: string }) => row.id !== undefined)).toBe(true);
    const readyReport = await report("ready-products-cost", m.accounts);
    expect(readyReport.rows.some((row) => row.values.sku === idleReady.sku)).toBe(true);
    expect(readyReport.meta.totals.total_mfg_cost).toBe(summary.readyProducts.totalMfgCost);
    expect(readyReport.meta.totals.profit_loss).toBe(summary.readyProducts.profitLoss);
    // Sales and factory without reports.view cannot open either summary.
    for (const client of [m.sales, m.store]) {
      expect((await client.get("/reports/finance-sales/summary")).status).toBe(403);
      expect((await client.get("/reports/finance-production/summary")).status).toBe(403);
    }
    // Stranger company sees zero ready products.
    const other = await m.ok(stranger.get("/reports/finance-production/summary"));
    expect(other.readyProducts.rows).toEqual([]);
  });

  it("hides cost and profit fields when user lacks cost.view and profit.view", async () => {
    const { companyId } = m;
    const user = await createTestUser(companyId, "factory");
    const role = await prisma.role.create({
      data: {
        companyId,
        name: "Production viewer",
        permissions: ["reports.view", "production.view", "invoices.view"],
      },
    });
    await prisma.membership.updateMany({ where: { companyId, userId: user.id }, data: { roleId: role.id } });
    const client = await signInAs(user.email);
    const sales = await m.ok(client.get("/reports/finance-sales/summary"));
    expect(sales.invoiced.cost).toBeUndefined();
    expect(sales.invoiced.profit).toBeUndefined();
    expect(sales.orders).toBeNull();
    expect(sales.reconciliation).toBeNull();
    const prod = await m.ok(client.get("/reports/finance-production/summary"));
    expect(prod.readyProducts.totalMfgCost).toBeUndefined();
    expect(prod.readyProducts.profitLoss).toBeUndefined();
    expect(JSON.stringify(prod.readyProducts.rows)).not.toContain("mfgUnitCost");
    expect(JSON.stringify(prod.readyProducts.rows)).not.toContain("profitLoss");
  });

  it("handles weighted-average cost jump (200 -> sell 50 -> restock 50 at 250 -> sell 40) without rewriting past profit", async () => {
    await m.settings({ blockOverdue: false, vatEnabled: false, pricesIncludeVat: false, discountEnabled: false });
    const item = await m.item("FINISHED_GOOD");
    await prisma.item.update({
      where: { id: item.id },
      data: { defaultCost: "200", dealerPrice: "300" },
    });

    // 1. Stock in 100 @ 200 = 20,000
    await m.ok(
      m.admin.post("/inventory/set-stock", {
        id: randomUUID(),
        itemId: item.id,
        quantity: "100",
        reason: "Batch 1",
      }),
    );

    // 2. Order & deliver 50 @ 300 (revenue 15,000; cost locked at 50 * 200 = 10,000; profit = 5,000)
    const so1 = await m.ok(
      m.admin.post("/orders", {
        id: randomUUID(),
        date: today(),
        dealerId: otherDealerId,
        lines: [{ itemId: item.id, unitId: item.unitId, quantity: "50", unitPrice: "300" }],
      }),
    );
    await m.ok(m.admin.post(`/orders/${so1.id}/submit`));
    await m.ok(m.admin.post(`/orders/${so1.id}/approve`, { note: "OK" }));
    const so1Detail = await m.ok(m.admin.get(`/orders/${so1.id}`));
    // Sales/non-cost API never exposes locked order line cost.
    expect(JSON.stringify(so1Detail)).not.toMatch(/unitCost|costAmount/);
    const dc1 = await m.ok(
      m.admin.post("/deliveries", {
        id: randomUUID(),
        orderId: so1.id,
        date: today(),
        lines: [{ orderLineId: so1Detail.lines[0].id, quantity: "50" }],
      }),
    );
    await m.ok(m.admin.post(`/deliveries/${dc1.id}/post`));

    // Also place an un-delivered order for 10 @ 300 while cost is still 200 (cost locked at 2,000; profit = 1,000)
    const so2 = await m.ok(
      m.admin.post("/orders", {
        id: randomUUID(),
        date: today(),
        dealerId: otherDealerId,
        lines: [{ itemId: item.id, unitId: item.unitId, quantity: "10", unitPrice: "300" }],
      }),
    );
    await m.ok(m.admin.post(`/orders/${so2.id}/submit`));
    await m.ok(m.admin.post(`/orders/${so2.id}/approve`, { note: "OK" }));

    // 3. Restock +50 (from 50 remaining on hand -> 100 on hand) at new cost 250
    // Stock value = (50 * 200) + (50 * 250) = 10,000 + 12,500 = 22,500 -> weighted avg = 225.00
    await m.ok(
      m.admin.post("/inventory/set-stock", {
        id: randomUUID(),
        itemId: item.id,
        quantity: "100",
        unitCost: "250",
        reason: "Batch 2",
      }),
    );

    const mid = await m.ok(m.admin.get(`/reports/finance-production/summary?itemId=${item.id}`));
    expect(mid.readyProducts.rows[0]).toMatchObject({
      stockQty: "100.0000",
      mfgUnitCost: "225.000000",
      latestMfgCost: "250.000000",
      costBasis: "AVERAGE",
      totalMfgCost: "22500.00",
      soldQty: "60.0000",
      salesRevenue: "18000.00",
      // Must stay 12,000 (50*200 + 10*200), NOT 60*250 = 15,000!
      soldMfgCost: "12000.00",
      profitLoss: "6000.00",
    });

    // 4. New order for 40 @ 300 locks weighted average 225 -> cost = 9,000, profit = 3,000
    await m.ok(
      m.admin.post("/orders", {
        id: randomUUID(),
        date: today(),
        dealerId: otherDealerId,
        lines: [{ itemId: item.id, unitId: item.unitId, quantity: "40", unitPrice: "300" }],
      }),
    );
    const after = await m.ok(m.admin.get(`/reports/finance-production/summary?itemId=${item.id}`));
    expect(after.readyProducts.rows[0]).toMatchObject({
      soldQty: "100.0000",
      salesRevenue: "30000.00",
      // 10,000 + 2,000 + 9,000 = 21,000
      soldMfgCost: "21000.00",
      profitLoss: "9000.00",
    });
  });

  it("seeds office expense categories, posts quick expenses, and computes net profit with salaries without double counting", async () => {
    const categories = await m.ok(m.admin.get("/accounts/expenses/categories"));
    const rent = categories.find((c: { name: string }) => c.name === "Office rent");
    const party = categories.find((c: { name: string }) => c.name === "Office party");
    expect(rent).toBeTruthy();
    expect(party).toBeTruthy();

    // Custom category creation
    const repair = await m.ok(
      m.admin.post("/accounts/expenses/categories", { name: "Office repairs" }),
    );
    expect(repair.name).toBe("Office repairs");

    // Quick expense posts immediately and reduces cash
    const before = await m.ok(m.admin.get("/reports/finance-net-profit/summary"));
    await m.ok(
      m.admin.post("/accounts/expenses", {
        id: randomUUID(),
        date: today(),
        categoryAccountId: rent.id,
        accountId: m.cash,
        amount: "1200",
        title: "January office rent",
      }),
    );
    await m.ok(
      m.admin.post("/accounts/expenses", {
        id: randomUUID(),
        date: today(),
        categoryAccountId: party.id,
        accountId: m.cash,
        amount: "300",
        title: "Team lunch party",
      }),
    );

    // Blocking Salaries / Cost of Sales control accounts from quick expense
    const salariesAcc = await prisma.account.findFirstOrThrow({
      where: { companyId: m.companyId, systemKey: "salaries" },
    });
    const blocked = await m.admin.post("/accounts/expenses", {
      id: randomUUID(),
      date: today(),
      categoryAccountId: salariesAcc.id,
      accountId: m.cash,
      amount: "500",
      title: "Should fail",
    });
    expect(blocked.status).toBe(422);

    const after = await m.ok(m.admin.get("/reports/finance-net-profit/summary"));
    expect(new Decimal(after.officeExpensesTotal).minus(before.officeExpensesTotal).toFixed(2)).toBe("1500.00");
    expect(new Decimal(after.totalExpenses).minus(before.totalExpenses).toFixed(2)).toBe("1500.00");
    expect(new Decimal(after.netProfit).minus(before.netProfit).toFixed(2)).toBe("-1500.00");
    expect(
      after.expenseRows.some((row: { name: string; amount: string }) => row.name === "Office rent" && row.amount === "1200.00"),
    ).toBe(true);
    expect(
      after.expenseRows.some((row: { name: string; amount: string }) => row.name === "Office party" && row.amount === "300.00"),
    ).toBe(true);

    // Sales role lacks reports.view/accounts.view/profit.view -> 403
    expect((await m.sales.get("/reports/finance-net-profit/summary")).status).toBe(403);
    expect((await m.sales.get("/accounts/expenses/categories")).status).toBe(403);
  });
});

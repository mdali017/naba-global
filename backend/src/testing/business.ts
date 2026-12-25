import { randomUUID } from "node:crypto";
import { today } from "../lib/dates.js";
import { prisma } from "../lib/prisma.js";
import { tinyPng } from "./fixtures.js";
import type { Market } from "./market.js";

/**
 * Fills a company with at least one of everything it can have: every list, every kind of document,
 * posted, waiting and undone. For tests about all records of a company.
 */
export async function fillCompany(m: Market) {
  const { companyId, admin, accounts, store, ok, sell } = m;
  const accountOf = async (systemKey: string) =>
    (await prisma.account.findFirstOrThrow({ where: { companyId, systemKey } })).id;
  const master = async (kind: string, name: string) =>
    (await ok(admin.post(`/masters/${kind}`, { name }))).id as string;

  // Settings, people and lists.
  await ok(admin.patch("/settings/profile", {
    name: "ব্যাকআপ \"Test\" <Company>",
    address: "Example Road\nDhaka",
    financialYearStart: 7,
  }));
  await ok(admin.upload("put", "/settings/logo", tinyPng));
  await m.settings({ vatEnabled: true, discountEnabled: true, maxDiscount: "50", commissionEnabled: true });
  const territoryId = await master("territory", "North");
  const listId = await master("price_list", "Wholesale");
  const { id: roleId } = await prisma.role.findFirstOrThrow({ where: { companyId, systemKey: "sales" } });
  const email = `${randomUUID()}@example.test`;
  await ok(admin.post("/users", { name: "Territory Person", email, roleId, territoryIds: [territoryId] }));
  const { id: employeeId } = await ok(admin.post("/employees", { name: "Test Person", joiningDate: "2025-01-15" }));

  // Something to sell, with another unit and a price of its own on a list.
  await ok(admin.post("/pricing/tax-rates", { code: "STD", name: "Standard", rate: "15", effectiveFrom: "2026-01-01" }));
  const item = await m.goods("115", { stock: "50", cost: "61.37" });
  const cartonId = await master("unit", "Carton");
  const product = await ok(admin.get(`/products/${item.id}`));
  await ok(admin.patch(`/products/${item.id}`, {
    sku: "=1+1",
    name: "Glue 'extra'; DROP TABLE items;--",
    type: product.type,
    unitId: item.unitId,
    dealerPrice: "115",
    mrp: "130.55",
    minStock: "5",
    taxCode: "STD",
    units: [{ unitId: cartonId, factor: "12.5" }],
    listPrices: [{ listId, price: "99.99" }],
  }));
  const dealerId = await m.dealer({ territoryId, openingBalance: "1000.10", openingDate: today() });
  const always = { startsOn: today(), endsOn: null };
  await ok(admin.post("/pricing/discount-rules", {
    name: "2%", target: "LINE", kind: "PERCENT", value: "2", ...always,
  }));
  await ok(admin.post("/pricing/commission-rules", {
    name: "3%", period: "INVOICE", basis: "NET_SALES", kind: "PERCENT", value: "3", ...always,
  }));

  // Sales, a return, money in every state, and a commission.
  const invoice = await m.invoice(dealerId, [sell(item, "7", { discount: "33.33" })], { transportCharge: "120.50" });
  await m.sendBack(invoice, [{ good: "2", damaged: "1" }]);
  const undone = await m.sendBack(invoice, [{ good: "1" }]);
  await ok(admin.post(`/sales-returns/${undone}/reverse`, { reason: "Wrong dealer" }));
  await m.pay(dealerId, "2500");
  const wrong = await m.pay(dealerId, "70");
  await ok(admin.post(`/payments/${wrong}/reverse`, { reason: "Typing mistake" }));
  const cheque = m.paymentBody(dealerId, "250", { method: "CHEQUE", accountId: m.bank, reference: "C-1" });
  await ok(accounts.post("/payments", cheque));
  await ok(accounts.post(`/payments/${cheque.id}/post`));
  const refund = { id: randomUUID(), dealerId, date: today(), amount: "10", method: "CASH", accountId: m.cash, reason: "Asked for it" };
  await ok(accounts.post("/refunds", refund));
  await ok(accounts.post(`/refunds/${refund.id}/post`));
  await m.pendingOrder(dealerId, [sell(item, "2")]);
  await ok(accounts.post(`/receivables/${dealerId}/follow-ups`, { note: "Call again", nextDate: today() }));
  await ok(admin.post("/commissions/work-out"));
  for (const { id, status } of await ok(admin.get("/commissions"))) {
    if (status !== "ACCRUED") continue;
    for (const step of ["review", "approve", "credit"]) await ok(admin.post(`/commissions/${id}/${step}`));
  }

  // Buying: received, billed, paid, and something sent back, with the paper of the supplier.
  const supplierId = await m.supplier({ openingBalance: "45.45", openingDate: today() });
  const resin = await m.item("RAW_MATERIAL");
  const order = await m.approvedOrder(supplierId, [m.lineOf(resin, "100", "20")], { landedCost: "33.33" });
  const paper = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(200_000, 7)]);
  await ok(admin.upload("post", `/purchase-orders/${order.id}/files?name=paper.pdf`, paper, "application/pdf"));
  const receiptId = await m.receive(order, ["60"]);
  const receiptLine = await prisma.goodsReceiptLine.findFirstOrThrow({ where: { companyId, receiptId } });
  await m.bill(supplierId, [receiptId], "1200", { taxAmount: "180" });
  const back = {
    id: randomUUID(),
    receiptId,
    date: today(),
    reason: "Leaking",
    lines: [{ receiptLineId: receiptLine.id, quantity: "5" }],
  };
  await ok(store.post("/purchase-returns", back));
  await ok(admin.post(`/purchase-returns/${back.id}/post`));
  const paid = { id: randomUUID(), supplierId, date: today(), amount: "500", method: "BANK", accountId: m.bank, reference: "T-1" };
  await ok(accounts.post("/supplier-payments", paid));
  await ok(accounts.post(`/supplier-payments/${paid.id}/post`));

  // Making, counting, paying people, and the rest of the books.
  const count = {
    id: randomUUID(),
    type: "COUNT",
    date: today(),
    reason: "Counted",
    lines: [{ itemId: resin.id, quantity: "54.5" }],
  };
  await ok(store.post("/inventory/adjustments", count));
  await ok(store.post(`/inventory/adjustments/${count.id}/submit`));
  await ok(admin.post(`/inventory/adjustments/${count.id}/approve`));
  const coat = await m.item("FINISHED_GOOD");
  const production = {
    id: randomUUID(),
    date: today(),
    outputItemId: coat.id,
    goodQuantity: "8",
    lines: [{ itemId: resin.id, unitId: resin.unitId, quantity: "10", wasted: "2" }],
    costs: { laborCost: "100", overheadCost: "20", scrapValue: "0", abnormalLoss: "15" },
  };
  await ok(admin.post("/production", production));
  await ok(admin.post(`/production/${production.id}/submit`));
  await ok(admin.post(`/production/${production.id}/approve`));
  const salary = { id: randomUUID(), employeeId, month: today().slice(0, 7), payable: "9000", deduction: "500" };
  await ok(admin.post("/salaries", salary));
  await ok(admin.post(`/salaries/${salary.id}/post`));
  const payout = { date: today(), method: "CASH", accountId: m.cash };
  await ok(accounts.post(`/salaries/${salary.id}/pay`, { ...payout, id: randomUUID(), amount: "4000" }));
  await ok(accounts.post("/salary-payments", { ...payout, id: randomUUID(), employeeId, amount: "50" }));
  const investment = { id: randomUUID(), type: "CAPITAL", date: today(), title: "Start", amount: "50000", accountId: m.bank };
  await ok(admin.post("/accounts/entries", investment));
  await ok(admin.post(`/accounts/entries/${investment.id}/approve`));
  const rent = {
    id: randomUUID(), type: "EXPENSE", date: today(), title: "Rent", amount: "1000.01", accountId: m.cash, otherAccountId: await accountOf("otherExpenses"),
  };
  await ok(accounts.post("/accounts/entries", rent));
  const book = await ok(admin.get(`/accounts/book?accountId=${m.bank}&from=${today()}&to=${today()}`));
  await ok(admin.post(`/accounts/book/${book.rows[0].id}/match`, { matched: true }));
  return { dealerId, item, invoice };
}

import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { baseURL } from "../playwright.config";
import { newDealer, newItem, save, today } from "./helpers";

/**
 * Fills a company of its own with every kind of document and returns the pages that show one of
 * them, change it, or start the next one from it.
 */
export async function pagesOfDocuments(page: Page): Promise<string[]> {
  const date = today();
  const get = async (path: string) => (await (await page.request.get(`/api/v1${path}`)).json()).data;
  /** Saves a document as a draft, and takes it through the steps that are named. */
  async function add(path: string, body: object, ...steps: string[]) {
    const id = randomUUID();
    await save(page, path, { id, date, ...body });
    for (const step of steps) await save(page, `${path}/${id}/${step}`);
    return id;
  }

  await save(page, "/masters/unit", { name: "Piece" });
  const places = await get("/money-accounts");
  const accountId = places.find(({ kind }: { kind: string }) => kind === "CASH").id;
  const chart = await get("/accounts/chart");
  const otherAccountId = chart.find(({ systemKey }: { systemKey: string }) => systemKey === "otherExpenses").id;
  const cash = { amount: "1250.75", method: "CASH", accountId };

  const stock = { quantity: "500", unitCost: "160.25" };
  const resin = await newItem(page, "RAW_MATERIAL", "Sample Resin for Waterproofing", stock);
  const coat = await newItem(page, "FINISHED_GOOD", "Sample Roof Coat", stock, { dealerPrice: "1200" });
  const { id: supplierId } = await save(page, "/suppliers", { name: "Sample Chemicals Limited", paymentDays: 30 });
  const dealer = await newDealer(page, { openingBalance: "1500", openingDate: date });
  const { id: employeeId } = await save(page, "/employees", { name: "Sample Operator" });

  // Buying.
  const bought = { supplierId, lines: [{ itemId: resin.id, unitId: resin.unitId, quantity: "100", unitCost: "165.25" }] };
  const purchaseDraft = await add("/purchase-orders", bought);
  const purchase = await add("/purchase-orders", bought, "submit", "approve");
  const [purchaseLine] = (await get(`/purchase-orders/${purchase}`)).lines;
  const arrived = { orderId: purchase, lines: [{ orderLineId: purchaseLine.id, accepted: "40" }] };
  const receipt = await add("/goods-receipts", arrived, "post");
  const receiptDraft = await add("/goods-receipts", arrived);
  const [receiptLine] = (await get(`/goods-receipts/${receipt}`)).lines;
  const sentBack = { receiptId: receipt, reason: "Leaking", lines: [{ receiptLineId: receiptLine.id, quantity: "2" }] };
  const purchaseReturn = await add("/purchase-returns", sentBack);
  const bill = await add("/supplier-bills", {
    supplierId, receiptIds: [receipt], invoiceNumber: "SAMPLE-1", dueDate: date, netAmount: "6610",
  });
  const supplierPayment = await add("/supplier-payments", { ...cash, supplierId });

  // Making and counting.
  const production = await add("/production", {
    outputItemId: coat.id,
    goodQuantity: "10",
    lines: [{ itemId: resin.id, unitId: resin.unitId, quantity: "20" }],
  });
  const count = await add("/inventory/adjustments", {
    type: "COUNT", reason: "Counted", lines: [{ itemId: resin.id, quantity: "530" }],
  });

  // Selling.
  await page.request.patch("/api/v1/pricing/settings", {
    headers: { Origin: baseURL },
    data: {
      vatEnabled: false, pricesIncludeVat: false, discountEnabled: false, maxDiscount: "0", commissionEnabled: true, blockOverdue: false,
    },
  });
  await save(page, "/pricing/commission-rules", {
    name: "3%", period: "INVOICE", basis: "NET_SALES", kind: "PERCENT", value: "3", startsOn: date, endsOn: null,
  });
  const wanted = { dealerId: dealer.id, lines: [{ itemId: coat.id, unitId: coat.unitId, quantity: "12" }] };
  const orderDraft = await add("/orders", wanted);
  const order = await add("/orders", wanted, "submit", "approve");
  const [orderLine] = (await get(`/orders/${order}`)).lines;
  const sent = { orderId: order, lines: [{ orderLineId: orderLine.id, quantity: "5" }] };
  const delivery = await add("/deliveries", sent, "post");
  const deliveryDraft = await add("/deliveries", sent);
  const { invoice } = await get(`/deliveries/${delivery}`);
  const [invoiceLine] = (await get(`/invoices/${invoice.id}`)).lines;
  const salesReturn = await add("/sales-returns", {
    invoiceId: invoice.id, reason: "Broken", lines: [{ invoiceLineId: invoiceLine.id, good: "1" }],
  });
  const payment = await add("/payments", { ...cash, dealerId: dealer.id });
  const refund = await add("/refunds", { ...cash, dealerId: dealer.id, reason: "Asked for it back" });
  await save(page, "/commissions/work-out");
  const [commission] = await get("/commissions");

  // People, the books and the rest.
  const month = date.slice(0, 7);
  const salary = await add("/salaries", { employeeId, month, payable: "18500" });
  const advance = await add("/salary-payments", { ...cash, employeeId });
  const expense = await add("/accounts/entries", {
    type: "EXPENSE", title: "Office rent", amount: "15000", accountId, otherAccountId,
  });
  await save(page, "/backups");
  let backup: { id: string; status: string };
  do [backup] = await get("/backups");
  while (backup!.status === "RUNNING");
  const [role] = await get("/roles");

  const withEdit = (path: string, id: string) => [`${path}/${id}`, `${path}/${id}/edit`];
  return [
    `/products/${coat.id}`,
    `/suppliers/${supplierId}`,
    `/employees/${employeeId}`,
    `/inventory/${coat.id}`,
    `/purchase-orders/${purchaseDraft}/edit`,
    `/goods-receipts/${receiptDraft}/edit`,
    ...withEdit("/goods-receipts/returns", purchaseReturn),
    ...withEdit("/supplier-bills", bill),
    ...withEdit("/supplier-payments", supplierPayment),
    ...withEdit("/production", production),
    `/inventory/adjustments/${count}/edit`,
    `/orders/${orderDraft}/edit`,
    `/deliveries/${deliveryDraft}/edit`,
    `/returns/${salesReturn}/edit`,
    `/payments/${payment}/edit`,
    `/payments/refunds/${refund}/edit`,
    `/pricing-rules/commissions/${commission.id}`,
    ...withEdit("/salary-payments", salary),
    `/salary-payments/payments/${advance}`,
    ...withEdit("/accounts", expense),
    `/settings/backups/${backup!.id}`,
    `/users/roles/${role.id}`,
    // Forms that start from what the button before them was about.
    `/goods-receipts/new?order=${purchase}`,
    `/goods-receipts/returns/new?receipt=${receipt}`,
    `/supplier-bills/new?supplier=${supplierId}`,
    `/supplier-payments/new?supplier=${supplierId}&amount=1500`,
    `/deliveries/new?order=${order}`,
    `/payments/new?dealer=${dealer.id}&amount=1500`,
    `/payments/refunds/new?dealer=${dealer.id}`,
  ];
}

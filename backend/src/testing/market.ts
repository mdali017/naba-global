import { randomUUID } from "node:crypto";
import { today } from "../lib/dates.js";
import { prisma } from "../lib/prisma.js";
import { createFactory } from "./factory.js";

type Item = { id: string; unitId: string };
type Line = { itemId: string; unitId: string; quantity: string } & Record<string, unknown>;

/** A company that sells: a factory (see createFactory) with dealers, orders and payments. */
export async function createMarket(name: string) {
  const f = await createFactory(name);
  const { companyId, admin, accounts, store, ok } = f;
  await ok(admin.post("/money-accounts", { name: "Test Bank", kind: "BANK" }));
  const places: { id: string; kind: string }[] = await ok(admin.get("/money-accounts"));
  const placeOf = (kind: string) => places.find((place) => place.kind === kind)!.id;
  const [cash, bank] = [placeOf("CASH"), placeOf("BANK")];

  const dealer = async (extra: object = {}) =>
    (
      await ok(
        admin.post("/dealers", {
          name: `Example Dealer ${randomUUID().slice(0, 4)}`,
          creditMode: "UNLIMITED",
          creditLimit: "0",
          creditDays: 30,
          ...extra,
        }),
      )
    ).id as string;

  /** Something to sell, with a price and enough of it in stock. */
  async function goods(price: string, { stock = "1000", cost = "60" } = {}) {
    const item = await f.item("TRADING_GOOD");
    await prisma.item.update({ where: { id: item.id }, data: { dealerPrice: price } });
    if (Number(stock) > 0) await f.buy(item, stock, cost);
    return item;
  }

  const sell = (item: Item, quantity: string, extra: object = {}): Line => ({
    itemId: item.id,
    unitId: item.unitId,
    quantity,
    ...extra,
  });
  const orderBody = (dealerId: string, lines: Line[], extra: object = {}) => ({
    id: randomUUID(),
    dealerId,
    date: today(),
    lines,
    ...extra,
  });

  /** An order that waits for approval. */
  async function pendingOrder(dealerId: string, lines: Line[], extra: object = {}) {
    const { id } = await ok(admin.post("/orders", orderBody(dealerId, lines, extra)));
    await ok(admin.post(`/orders/${id}/submit`));
    return id as string;
  }
  async function order(dealerId: string, lines: Line[], extra: object = {}) {
    const id = await pendingOrder(dealerId, lines, extra);
    await ok(admin.post(`/orders/${id}/approve`));
    return ok(admin.get(`/orders/${id}`));
  }

  const deliveryBody = (
    order: { id: string; lines: { id: string }[] },
    quantities: string[],
    extra: object = {},
  ) => ({
    id: randomUUID(),
    orderId: order.id,
    date: today(),
    lines: quantities.flatMap((quantity, index) =>
      Number(quantity) > 0 ? [{ orderLineId: order.lines[index]!.id, quantity }] : [],
    ),
    ...extra,
  });
  /** Delivers the given quantities, in the order of the lines, and returns the invoice. */
  async function deliver(
    order: { id: string; lines: { id: string }[] },
    quantities: string[],
    extra: object = {},
  ) {
    const { id } = await ok(store.post("/deliveries", deliveryBody(order, quantities, extra)));
    await ok(store.post(`/deliveries/${id}/post`));
    const { invoice } = await ok(admin.get(`/deliveries/${id}`));
    return ok(admin.get(`/invoices/${invoice.id}`));
  }
  /** Orders and delivers everything at once. */
  const invoice = async (dealerId: string, lines: Line[], extra: object = {}) =>
    deliver(
      await order(dealerId, lines, extra),
      lines.map((line) => line.quantity),
    );

  const paymentBody = (dealerId: string, amount: string, extra: object = {}) => ({
    id: randomUUID(),
    dealerId,
    date: today(),
    amount,
    method: "CASH",
    accountId: cash,
    ...extra,
  });
  async function pay(dealerId: string, amount: string, post: object = {}) {
    const { id } = await ok(accounts.post("/payments", paymentBody(dealerId, amount)));
    await ok(accounts.post(`/payments/${id}/post`, post));
    return id as string;
  }

  /** Sends goods back and approves the credit note. */
  async function sendBack(
    invoice: { id: string; lines: { id: string }[] },
    quantities: { good?: string; damaged?: string }[],
  ) {
    const lines = quantities.map((quantity, index) => ({
      invoiceLineId: invoice.lines[index]!.id,
      ...quantity,
    }));
    const body = { id: randomUUID(), invoiceId: invoice.id, date: today(), reason: "Test", lines };
    const { id } = await ok(admin.post("/sales-returns", body));
    await ok(admin.post(`/sales-returns/${id}/submit`));
    await ok(admin.post(`/sales-returns/${id}/approve`));
    return id as string;
  }

  const settings = (change: object) =>
    ok(
      admin.patch("/pricing/settings", {
        vatEnabled: false,
        pricesIncludeVat: false,
        discountEnabled: false,
        maxDiscount: "0",
        commissionEnabled: false,
        blockOverdue: true,
        ...change,
      }),
    );

  const balance = async (dealerId: string) =>
    (await ok(admin.get(`/dealers/${dealerId}`))).balance as string;
  const receivable = (dealerId: string) => ok(admin.get(`/receivables/${dealerId}`));
  const reserved = async (itemId: string) => {
    const { _sum } = await prisma.stockBalance.aggregate({
      where: { companyId, itemId },
      _sum: { reserved: true },
    });
    return (_sum.reserved ?? 0).toString();
  };

  /** The open items of all dealers agree with the receivables and advances in the books. */
  async function expectDuesToAgree() {
    const [debts] = await prisma.$queryRaw<{ total: string }[]>`
      SELECT COALESCE(SUM(open), 0)::numeric(18,2)::text AS total FROM erp.dealer_debts
      WHERE company_id = ${companyId}::uuid`;
    const [credits] = await prisma.$queryRaw<{ total: string }[]>`
      SELECT (-COALESCE(SUM(open), 0))::numeric(18,2)::text AS total FROM erp.dealer_credits
      WHERE company_id = ${companyId}::uuid`;
    return {
      items: [debts!.total, credits!.total],
      books: [await f.balanceOf("receivables"), await f.balanceOf("dealerAdvances")],
    };
  }

  return {
    ...f,
    cash,
    bank,
    dealer,
    goods,
    sell,
    orderBody,
    pendingOrder,
    order,
    deliveryBody,
    deliver,
    invoice,
    paymentBody,
    pay,
    sendBack,
    settings,
    balance,
    receivable,
    reserved,
    expectDuesToAgree,
  };
}

export type Market = Awaited<ReturnType<typeof createMarket>>;

import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, today } from "../../lib/dates.js";
import { prisma } from "../../lib/prisma.js";
import { signInAs } from "../../testing/client.js";
import { createTestCompany, createTestUser } from "../../testing/fixtures.js";
import { createMarket, type Market } from "../../testing/market.js";

let m: Market;
let stranger: Awaited<ReturnType<typeof signInAs>>;
beforeAll(async () => {
  m = await createMarket("Sales");
  stranger = await signInAs((await createTestCompany("Sales 2")).admin.email);
});
afterAll(async () => {
  await m.expectBooksToAgree();
  const { items, books } = await m.expectDuesToAgree();
  expect(items).toEqual(books);
});

const codeOf = (res: { body: { error?: { code: string } } }) => res.body.error?.code;

describe("the SRD example of module 8", () => {
  it("orders 100, delivers 40: invoice and stock-out are 40, and 60 stay reserved", async () => {
    const item = await m.goods("100", { stock: "150", cost: "60" });
    const dealerId = await m.dealer();
    const order = await m.order(dealerId, [m.sell(item, "100")]);
    expect(await m.reserved(item.id)).toBe("100");
    // Approval alone changes nothing in what the dealer owes.
    expect(await m.balance(dealerId)).toBe("0.00");

    const invoice = await m.deliver(order, ["40"]);
    expect(invoice).toMatchObject({ total: "4000.00", open: "4000.00", costAmount: "2400.00" });
    expect(invoice.lines).toMatchObject([{ quantity: "40.0000", unitPrice: "100.00" }]);
    expect(await m.stockOf(item.id)).toEqual(["110.0000", "6600.00"]);
    expect(await m.reserved(item.id)).toBe("60");
    expect(await m.balance(dealerId)).toBe("4000.00");

    const after = await m.ok(m.admin.get(`/orders/${order.id}`));
    expect(after.status).toBe("PARTLY_DELIVERED");
    expect(after.lines[0]).toMatchObject({ delivered: "40.0000", remaining: "60.0000", reserved: "60.0000" });
  });

  it("makes one invoice however often it is sent, and takes no more back than was sold", async () => {
    const item = await m.goods("100");
    const order = await m.order(await m.dealer(), [m.sell(item, "10")]);
    const body = m.deliveryBody(order, ["10"]);
    const first = await m.ok(m.store.post("/deliveries", body));
    const again = await m.ok(m.store.post("/deliveries", body));
    expect(again).toEqual(first);
    await m.ok(m.store.post(`/deliveries/${body.id}/post`));
    expect(codeOf(await m.store.post(`/deliveries/${body.id}/post`))).toBe("WRONG_STATUS");
    expect(await prisma.invoice.count({ where: { orderId: order.id } })).toBe(1);

    const { invoice } = await m.ok(m.admin.get(`/deliveries/${body.id}`));
    const { lines } = await m.ok(m.admin.get(`/invoices/${invoice.id}`));
    const back = (good: string, damaged = "0") =>
      m.admin.post("/sales-returns", {
        id: randomUUID(),
        invoiceId: invoice.id,
        date: today(),
        reason: "Too many",
        lines: [{ invoiceLineId: lines[0].id, good, damaged }],
      });
    const tooMany = await back("6", "4.0001");
    expect(tooMany.body.error).toMatchObject({
      code: "EXCEEDS_INVOICED",
      details: { remaining: "10.0000" },
    });
  });
});

describe("the SRD example of module 7", () => {
  it("40,000 due + 30,000 undelivered + 40,000 new needs an override above 100,000", async () => {
    const item = await m.goods("1000", { stock: "500" });
    const dealerId = await m.dealer({
      creditMode: "LIMITED",
      creditLimit: "100000",
      openingBalance: "40000",
    });
    // Ordered 50, delivered 20 and paid for them: 30,000 is still to be delivered.
    const running = await m.order(dealerId, [m.sell(item, "50")]);
    await m.deliver(running, ["20"]);
    await m.pay(dealerId, "20000");
    expect(await m.balance(dealerId)).toBe("40000.00");

    const id = await m.pendingOrder(dealerId, [m.sell(item, "40")]);
    const { credit } = await m.ok(m.admin.get(`/orders/${id}`));
    expect(credit).toMatchObject({
      outstanding: "40000.00",
      unbilled: "30000.00",
      orderTotal: "40000.00",
      exposure: "110000.00",
      problems: ["LIMIT"],
    });
    const blocked = await m.admin.post(`/orders/${id}/approve`);
    expect(blocked.body.error).toMatchObject({
      code: "CREDIT_BLOCKED",
      details: { limit: "100000.00", exposure: "110000.00" },
    });
    expect(await m.reserved(item.id)).toBe("30");

    await m.ok(m.admin.post(`/orders/${id}/approve`, { overrideReason: "Pays next week" }));
    const order = await m.ok(m.admin.get(`/orders/${id}`));
    expect(order).toMatchObject({ status: "APPROVED", overrideReason: "Pays next week" });
    const log = await prisma.auditLog.findFirst({ where: { targetId: id, action: "order.override" } });
    expect(log).toMatchObject({ reason: "Pays next week" });
  });
});

describe("credit rules", () => {
  it("tell cash only, no limit and unlimited apart", async () => {
    const item = await m.goods("100");
    const problems = async (extra: object, order: object = {}) => {
      const body = m.orderBody(await m.dealer(extra), [m.sell(item, "1")], order);
      const { id: _id, ...input } = body;
      return (await m.ok(m.admin.post("/orders/quote", input))).credit.problems;
    };
    const limited = { creditMode: "LIMITED", creditDays: 30 };
    expect(await problems({ creditMode: "UNLIMITED" })).toEqual([]);
    expect(await problems({ ...limited, creditLimit: "0" })).toEqual(["LIMIT"]);
    expect(await problems({ ...limited, creditLimit: "100" })).toEqual([]);
    expect(await problems({ ...limited, creditLimit: "99.99" })).toEqual(["LIMIT"]);
    expect(await problems({ creditMode: "CASH_ONLY", creditLimit: "5000" })).toEqual(["LIMIT"]);
    expect(await problems({ creditMode: "CASH_ONLY", openingBalance: "-100" })).toEqual([]);
    expect(await problems({ ...limited, creditLimit: "100" }, { paymentDays: 31 })).toEqual(["TERMS"]);
  });

  it("block a dealer with an overdue invoice, until the rule is switched off", async () => {
    const item = await m.goods("100");
    const dealerId = await m.dealer({
      creditDays: 10,
      openingBalance: "500",
      openingDate: addDays(today(), -11),
    });
    const id = await m.pendingOrder(dealerId, [m.sell(item, "1")]);
    const blocked = await m.admin.post(`/orders/${id}/approve`);
    expect(blocked.body.error.details).toMatchObject({ overdue: "500.00", problems: ["OVERDUE"] });

    await m.settings({ blockOverdue: false });
    await m.ok(m.admin.post(`/orders/${id}/approve`));
    await m.settings({});
  });

  it("can only be overridden by someone with that permission", async () => {
    const role = await m.ok(
      m.admin.post("/roles", {
        name: "Order approver",
        assignedOnly: false,
        permissions: ["orders.view", "orders.create", "orders.approve", "dealers.view"],
      }),
    );
    const user = await createTestUser(m.companyId, "sales");
    await prisma.membership.updateMany({ where: { userId: user.id }, data: { roleId: role.id } });
    const approver = await signInAs(user.email);
    const item = await m.goods("100");
    const id = await m.pendingOrder(await m.dealer({ creditMode: "LIMITED" }), [m.sell(item, "1")]);
    const res = await approver.post(`/orders/${id}/approve`, { overrideReason: "Trust me" });
    expect(codeOf(res)).toBe("CREDIT_BLOCKED");
  });
});

describe("reserved stock", () => {
  it("is never promised twice, and is free again after cancelling or closing", async () => {
    const item = await m.goods("100", { stock: "10" });
    const dealerId = await m.dealer();
    const order = await m.order(dealerId, [m.sell(item, "8")]);
    const second = await m.pendingOrder(dealerId, [m.sell(item, "3")]);
    const refused = await m.admin.post(`/orders/${second}/approve`);
    expect(refused.body.error).toMatchObject({
      code: "INSUFFICIENT_STOCK",
      details: { available: "2.0000" },
    });

    await m.deliver(order, ["5"]);
    expect(await m.reserved(item.id)).toBe("3");
    expect(codeOf(await m.admin.post(`/orders/${order.id}/cancel`, { reason: "Too late" }))).toBe("WRONG_STATUS");
    await m.ok(m.admin.post(`/orders/${order.id}/close`, { reason: "Enough" }));
    expect(await m.reserved(item.id)).toBe("0");

    await m.ok(m.admin.post(`/orders/${second}/approve`));
    await m.ok(m.admin.post(`/orders/${second}/cancel`, { reason: "Changed their mind" }));
    expect(await m.reserved(item.id)).toBe("0");
    expect(await m.stockOf(item.id)).toEqual(["5.0000", "300.00"]);
  });

  it("cannot be used up by anything else", async () => {
    const item = await m.goods("100", { stock: "10" });
    await m.order(await m.dealer(), [m.sell(item, "8")]);
    const body = {
      id: randomUUID(),
      type: "WRITE_OFF",
      date: today(),
      reason: "Broken in the store",
      lines: [{ itemId: item.id, quantity: "3" }],
    };
    const { id } = await m.ok(m.admin.post("/inventory/adjustments", body));
    await m.ok(m.admin.post(`/inventory/adjustments/${id}/submit`));
    expect(codeOf(await m.admin.post(`/inventory/adjustments/${id}/approve`))).toBe("INSUFFICIENT_STOCK");
  });

  it("is kept in stock units when sold in a larger unit, to the last piece", async () => {
    const item = await m.goods("10", { stock: "100" });
    const carton = (await m.ok(m.admin.post("/masters/unit", { name: "Carton" }))).id;
    await prisma.itemUnit.create({
      data: { companyId: m.companyId, itemId: item.id, unitId: carton, factor: "3.333333" },
    });
    const order = await m.order(await m.dealer(), [{ ...m.sell(item, "3"), unitId: carton }]);
    // The price of one piece is on the list, so a carton costs 3.333333 times as much.
    expect(order.lines[0]).toMatchObject({ unitPrice: "33.33", grossAmount: "99.99" });
    expect(await m.reserved(item.id)).toBe("10");
    for (const part of ["1", "1", "1"]) await m.deliver(order, [part]);
    expect(await m.reserved(item.id)).toBe("0");
    expect((await m.stockOf(item.id))[0]).toBe("90.0000");
  });
});

describe("deliveries", () => {
  it("cannot take more than what is left of the order", async () => {
    const item = await m.goods("100");
    const order = await m.order(await m.dealer(), [m.sell(item, "10")]);
    await m.deliver(order, ["6"]);
    const res = await m.store.post("/deliveries", m.deliveryBody(order, ["4.0001"]));
    expect(res.body.error).toMatchObject({
      code: "EXCEEDS_ORDER",
      details: { remaining: "4.0000" },
    });
  });

  it("share price, discount, VAT and transport so that all invoices add up to the order", async () => {
    await m.settings({ vatEnabled: true, discountEnabled: true, maxDiscount: "100" });
    await m.ok(
      m.admin.post("/pricing/tax-rates", {
        code: "STD",
        name: "Test rate",
        rate: "15",
        effectiveFrom: addDays(today(), -30),
      }),
    );
    const item = await m.goods("33.33");
    await prisma.item.update({ where: { id: item.id }, data: { taxCode: "STD" } });
    const order = await m.order(await m.dealer(), [m.sell(item, "7", { discount: "10" })], {
      transportCharge: "100",
    });
    const invoices: Record<string, string>[] = [];
    for (const part of ["1", "2", "4"]) invoices.push(await m.deliver(order, [part]));
    const total = (key: string) =>
      invoices.reduce((sum, invoice) => sum + Math.round(Number(invoice[key]) * 100), 0) / 100;
    for (const key of ["grossAmount", "discountAmount", "netAmount", "taxAmount", "transportCharge", "total"]) {
      expect(total(key), key).toBe(Number(order[key]));
    }
    for (const invoice of invoices) {
      expect(
        Number(invoice.netAmount) + Number(invoice.taxAmount) + Number(invoice.transportCharge),
      ).toBeCloseTo(Number(invoice.total), 6);
    }
    await m.settings({});
  });

  it("are refused for an order that is not approved, and for another company", async () => {
    const item = await m.goods("100");
    const id = await m.pendingOrder(await m.dealer(), [m.sell(item, "1")]);
    const order = await m.ok(m.admin.get(`/orders/${id}`));
    expect(codeOf(await m.store.post("/deliveries", m.deliveryBody(order, ["1"])))).toBe("WRONG_STATUS");
    for (const path of [`/orders/${id}`, `/receivables/${order.dealer.id}`]) {
      expect((await stranger.get(path)).status, path).toBe(404);
    }
    expect((await stranger.post(`/orders/${id}/approve`)).status).toBe(404);
    expect((await stranger.post("/deliveries", m.deliveryBody(order, ["1"]))).status).toBe(422);
  });
});

describe("prices of an order", () => {
  it("come from the dealer's own price list, and another price is seen by who approves", async () => {
    const item = await m.goods("100");
    const list = (await m.ok(m.admin.post("/masters/price_list", { name: "Special" }))).id;
    await prisma.itemListPrice.create({
      data: { companyId: m.companyId, itemId: item.id, listId: list, price: "90" },
    });
    const dealerId = await m.dealer({ priceListId: list });
    const order = await m.order(dealerId, [m.sell(item, "1")]);
    expect(order.lines[0]).toMatchObject({ listPrice: "90.00", unitPrice: "90.00" });
    const cheaper = await m.order(dealerId, [m.sell(item, "1", { unitPrice: "80" })]);
    expect(cheaper.lines[0]).toMatchObject({ listPrice: "90.00", unitPrice: "80.00" });

    // A new price does not change an order that was approved.
    await prisma.itemListPrice.updateMany({ where: { itemId: item.id }, data: { price: "95" } });
    expect((await m.deliver(order, ["1"])).total).toBe("90.00");
  });

  it("need a price, a discount that is allowed, and an approver for a large one", async () => {
    const free = await m.goods("0");
    const item = await m.goods("100");
    const dealerId = await m.dealer();
    const send = (lines: object[], extra = {}) =>
      m.admin.post("/orders", m.orderBody(dealerId, lines as never, extra));
    expect(codeOf(await send([m.sell(free, "1")]))).toBe("PRICE_MISSING");
    // Manual order discounts are accepted even when automatic discount rules are off.
    const direct = await m.ok(send([m.sell(item, "1", { discount: "1" })]));
    expect(await m.ok(m.admin.get(`/orders/${direct.id}`))).toMatchObject({
      total: "99.00",
      overDiscounted: false,
    });

    await m.settings({ discountEnabled: true, maxDiscount: "10" });
    expect(codeOf(await send([m.sell(item, "1", { discount: "100.01" })]))).toBe("DISCOUNT_TOO_LARGE");
    const id = await m.pendingOrder(dealerId, [m.sell(item, "1", { discount: "10.01" })]);
    expect(await m.ok(m.admin.get(`/orders/${id}`))).toMatchObject({ overDiscounted: true });
    const role = await m.ok(
      m.admin.post("/roles", {
        name: "Approver without discounts",
        assignedOnly: false,
        permissions: ["orders.view", "orders.approve"],
      }),
    );
    const user = await createTestUser(m.companyId, "sales");
    await prisma.membership.updateMany({ where: { userId: user.id }, data: { roleId: role.id } });
    const approver = await signInAs(user.email);
    expect(codeOf(await approver.post(`/orders/${id}/approve`))).toBe("DISCOUNT_NEEDS_APPROVAL");
    await m.ok(m.admin.post(`/orders/${id}/approve`));
    await m.settings({});
  });

  it("are refused without a VAT rate when VAT is on", async () => {
    await m.settings({ vatEnabled: true });
    const item = await m.goods("100");
    const res = await m.admin.post("/orders", m.orderBody(await m.dealer(), [m.sell(item, "1")]));
    expect(codeOf(res)).toBe("TAX_MISSING");
    await m.settings({});
  });
});

describe("people", () => {
  it("in sales see only their own dealers, no costs, and approve nothing", async () => {
    const item = await m.goods("100");
    const other = await m.dealer();
    const mine = (
      await m.ok(
        m.admin.post("/dealers", {
          name: "Own dealer",
          creditMode: "UNLIMITED",
          creditLimit: "0",
          creditDays: 7,
          salesExecutiveId: (await prisma.user.findFirstOrThrow({
            where: { name: "Test sales", memberships: { some: { companyId: m.companyId } } },
          })).id,
        }),
      )
    ).id;
    expect((await m.sales.post("/orders", m.orderBody(other, [m.sell(item, "1")]))).status).toBe(422);
    const { id } = await m.ok(m.sales.post("/orders", m.orderBody(mine, [m.sell(item, "2")])));
    await m.ok(m.sales.post(`/orders/${id}/submit`));
    expect((await m.sales.post(`/orders/${id}/approve`)).status).toBe(403);
    await m.ok(m.admin.post(`/orders/${id}/approve`));
    const invoice = await m.deliver(await m.ok(m.admin.get(`/orders/${id}`)), ["2"]);

    const theirs = await m.ok(m.sales.get(`/invoices/${invoice.id}`));
    expect(JSON.stringify(theirs)).not.toContain("cost");
    const list = await m.sales.get("/orders?pageSize=100");
    expect(list.body.data.map((row: { dealer: { id: string } }) => row.dealer.id)).toEqual([mine]);
    expect((await m.sales.get(`/receivables/${other}`)).status).toBe(404);
  });

  it("in the store deliver without seeing invoices", async () => {
    const item = await m.goods("100");
    const order = await m.order(await m.dealer(), [m.sell(item, "1")]);
    const { id } = await m.ok(m.store.post("/deliveries", m.deliveryBody(order, ["1"])));
    await m.ok(m.store.post(`/deliveries/${id}/post`));
    expect((await m.ok(m.store.get(`/deliveries/${id}`))).invoice).toBeNull();
    expect((await m.store.get("/invoices")).status).toBe(403);
    expect((await m.ok(m.store.get(`/orders/${order.id}`))).credit).toBeNull();
  });

  it("can record a cash advance atomically with a new order, while a cheque waits to clear", async () => {
    const item = await m.goods("500");
    const dealerId = await m.dealer();
    const accounts = await m.ok(m.admin.get("/money-accounts"));
    const cashId = accounts.find((account: { kind: string }) => account.kind === "CASH").id as string;
    const bankId = accounts.find((account: { kind: string }) => account.kind === "BANK").id as string;

    const cashOrder = m.orderBody(dealerId, [m.sell(item, "2")], {
      payment: { amount: "400", method: "CASH", accountId: cashId },
    });
    const createdCash = await m.ok(m.admin.post("/orders", cashOrder));
    const cashReceipt = await prisma.dealerPayment.findFirstOrThrow({
      where: { companyId: m.companyId, dealerId, amount: "400" },
    });
    expect(cashReceipt.status).toBe("POSTED");
    expect(await m.balance(dealerId)).toBe("-400.00");
    expect((await m.ok(m.admin.get(`/orders/${createdCash.id}`))).payments).toHaveLength(1);
    expect((await m.ok(m.store.get(`/orders/${createdCash.id}`))).payments).toEqual([]);
    const enPdf = await m.admin.get(`/orders/${createdCash.id}/pdf?language=en`);
    expect(enPdf.status).toBe(200);
    expect(enPdf.headers["content-type"]).toBe("application/pdf");
    const bnPdf = await m.admin.get(`/orders/${createdCash.id}/pdf?language=bn`);
    expect(bnPdf.status).toBe(200);
    expect(bnPdf.headers["content-type"]).toBe("application/pdf");

    const chequeOrder = m.orderBody(dealerId, [m.sell(item, "2")], {
      payment: { amount: "600", method: "CHEQUE", accountId: bankId, reference: "CHQ-101" },
    });
    const createdCheque = await m.ok(m.admin.post("/orders", chequeOrder));
    const chequeReceipt = await prisma.dealerPayment.findFirstOrThrow({
      where: { companyId: m.companyId, dealerId, reference: "CHQ-101" },
    });
    expect(chequeReceipt.status).toBe("PENDING_CLEARANCE");
    // Pending cheque does not lower the balance.
    expect(await m.balance(dealerId)).toBe("-400.00");
    const chequePdf = await m.admin.get(`/orders/${createdCheque.id}/pdf?language=bn`);
    expect(chequePdf.status).toBe(200);
    expect(chequePdf.headers["content-type"]).toBe("application/pdf");

    // Store users cannot attach payments.
    expect(
      (
        await m.store.post(
          "/orders",
          m.orderBody(dealerId, [m.sell(item, "1")], {
            payment: { amount: "100", method: "CASH", accountId: cashId },
          }),
        )
      ).status,
    ).toBe(403);
  });

  it("computes simple order displayStatus: PROCESSING, COMPLETE when due is 0, CANCELLED on return", async () => {
    const item = await m.goods("500", { stock: "50", cost: "200" });
    const dealerId = await m.dealer();
    const accounts = await m.ok(m.admin.get("/money-accounts"));
    const cashId = accounts.find((account: { kind: string }) => account.kind === "CASH").id as string;
    const bankId = accounts.find((account: { kind: string }) => account.kind === "BANK").id as string;

    // Unpaid order → PROCESSING
    const unpaid = await m.ok(m.admin.post("/orders", m.orderBody(dealerId, [m.sell(item, "2")])));
    expect((await m.ok(m.admin.get(`/orders/${unpaid.id}`))).displayStatus).toBe("PROCESSING");

    // Full cheque awaiting clearance does NOT reduce due → still PROCESSING
    const chequeOrder = await m.ok(
      m.admin.post(
        "/orders",
        m.orderBody(dealerId, [m.sell(item, "2")], {
          payment: { amount: "1000", method: "CHEQUE", accountId: bankId, reference: "CHQ-STATUS-1" },
        }),
      ),
    );
    expect((await m.ok(m.admin.get(`/orders/${chequeOrder.id}`))).displayStatus).toBe("PROCESSING");

    // Full cash payment (due = 0) → COMPLETE
    const paidOrder = await m.ok(
      m.admin.post(
        "/orders",
        m.orderBody(dealerId, [m.sell(item, "2")], {
          payment: { amount: "1000", method: "CASH", accountId: cashId },
        }),
      ),
    );
    const paidDetail = await m.ok(m.admin.get(`/orders/${paidOrder.id}`));
    expect(paidDetail).toMatchObject({ displayStatus: "COMPLETE", dueAmount: "0.00", paidAmount: "1000.00" });

    // Status filters match computed displayStatus
    const completeList = await m.ok(m.admin.get(`/orders?dealerId=${dealerId}&status=COMPLETE`));
    expect(completeList.map((row: { id: string }) => row.id)).toContain(paidOrder.id);
    expect(completeList.map((row: { id: string }) => row.id)).not.toContain(unpaid.id);
    expect(completeList.map((row: { id: string }) => row.id)).not.toContain(chequeOrder.id);

    const processingList = await m.ok(m.admin.get(`/orders?dealerId=${dealerId}&status=PROCESSING`));
    expect(processingList.map((row: { id: string }) => row.id)).toEqual(
      expect.arrayContaining([unpaid.id, chequeOrder.id]),
    );
    expect(processingList.map((row: { id: string }) => row.id)).not.toContain(paidOrder.id);

    // Order paid via invoice allocation (without order note) → COMPLETE; posted sales return → CANCELLED
    const dealer2 = await m.dealer();
    const invoicedOrder = await m.order(dealer2, [m.sell(item, "2")]);
    const invoice = await m.deliver(invoicedOrder, ["2"]);
    await m.pay(dealer2, "1000", {
      allocations: [{ target: "INVOICE", targetId: invoice.id, amount: "1000" }],
    });
    expect((await m.ok(m.admin.get(`/orders/${invoicedOrder.id}`))).displayStatus).toBe("COMPLETE");

    const invDetail = await m.ok(m.admin.get(`/invoices/${invoice.id}`));
    const returnId = randomUUID();
    await m.ok(
      m.admin.post("/sales-returns", {
        id: returnId,
        invoiceId: invoice.id,
        date: today(),
        reason: "Defective goods returned",
        lines: [{ invoiceLineId: invDetail.lines[0].id, good: "1", damaged: "0" }],
      }),
    );
    await m.ok(m.admin.post(`/sales-returns/${returnId}/submit`));
    await m.ok(m.admin.post(`/sales-returns/${returnId}/approve`));
    expect((await m.ok(m.admin.get(`/orders/${invoicedOrder.id}`))).displayStatus).toBe("CANCELLED");

    const cancelledList = await m.ok(m.admin.get(`/orders?dealerId=${dealer2}&status=CANCELLED`));
    expect(cancelledList.map((row: { id: string }) => row.id)).toContain(invoicedOrder.id);

    // Reversing the return restores COMPLETE status automatically
    await m.ok(m.admin.post(`/sales-returns/${returnId}/reverse`, { reason: "Recorded in error" }));
    expect((await m.ok(m.admin.get(`/orders/${invoicedOrder.id}`))).displayStatus).toBe("COMPLETE");

    // Unified /invoices/all register includes TAX, ORDER and printable PAYMENT invoices, newest first.
    const allInvoices = await m.ok(m.admin.get(`/invoices/all?dealerId=${dealer2}`));
    expect(allInvoices.map((row: { kind: string }) => row.kind)).toEqual(
      expect.arrayContaining(["ORDER", "TAX", "PAYMENT"]),
    );
    const times = allInvoices.map((row: { createdAt: string }) => new Date(row.createdAt).getTime());
    expect(times).toEqual([...times].sort((a, b) => b - a));
    const onlyOrders = await m.ok(m.admin.get(`/invoices/all?dealerId=${dealer2}&kind=ORDER`));
    expect(onlyOrders.every((row: { kind: string }) => row.kind === "ORDER")).toBe(true);
    const storeAll = await m.store.get("/invoices/all");
    expect(storeAll.status).toBe(403);
  });

  it("includes order lines, searches by product name/SKU, and computes /orders/summary accurately", async () => {
    const tag = randomUUID().slice(0, 8);
    const prodA = await m.goods("500", { stock: "50", cost: "300" });
    await prisma.item.update({
      where: { id: prodA.id },
      data: { name: `Unique Coat ${tag}`, sku: `UC-${tag}` },
    });
    const prodB = await m.goods("200", { stock: "50", cost: "100" });
    const dealerId = await m.dealer();

    const accounts = await m.ok(m.admin.get("/money-accounts"));
    const cashId = accounts.find((account: { kind: string }) => account.kind === "CASH").id as string;

    // Order 1 (PROCESSING): 2 x 500 + 1 x 200 = 1200, paid 400 -> due 800
    const order1 = await m.ok(
      m.admin.post(
        "/orders",
        m.orderBody(dealerId, [m.sell(prodA, "2"), m.sell(prodB, "1")], {
          payment: { amount: "400", method: "CASH", accountId: cashId },
        }),
      ),
    );

    // Order 2 (CANCELLED): 1 x 500 = 500 -> must be excluded from active summary totals
    const cancelledBody = m.orderBody(dealerId, [m.sell(prodA, "1")]);
    const cancelled = await m.ok(m.admin.post("/orders", cancelledBody));
    await m.ok(
      m.admin.post(`/orders/${cancelled.id}/cancel`, { reason: "Dealer cancelled" }),
    );

    // GET /orders returns lines and supports search by product name and SKU
    const byName = await m.ok(m.admin.get(`/orders?dealerId=${dealerId}&search=Unique%20Coat%20${tag}`));
    expect(byName).toHaveLength(2);
    const first = byName.find((row: { id: string }) => row.id === order1.id);
    expect(first.lines).toHaveLength(2);
    expect(first.lines[0]).toMatchObject({
      item: { id: prodA.id, name: `Unique Coat ${tag}`, sku: `UC-${tag}` },
      quantity: "2.0000",
    });

    const bySku = await m.ok(m.admin.get(`/orders?dealerId=${dealerId}&search=UC-${tag}`));
    expect(bySku).toHaveLength(2);

    // GET /orders/summary excludes CANCELLED from amounts
    const summary = await m.ok(m.admin.get(`/orders/summary?dealerId=${dealerId}`));
    expect(summary).toEqual({
      totalOrders: 2,
      processingCount: 1,
      completeCount: 0,
      cancelledCount: 1,
      dueOrderCount: 1,
      totalAmount: "1200.00",
      totalPaid: "400.00",
      totalDue: "800.00",
      collectedPercent: "33.33",
    });
  });
});

describe("the database", () => {
  it("refuses to change an invoice or an approved order, even by hand", async () => {
    const item = await m.goods("100");
    const invoice = await m.invoice(await m.dealer(), [m.sell(item, "1")]);
    await expect(
      prisma.invoice.updateMany({ where: { id: invoice.id }, data: { total: "1" } }),
    ).rejects.toThrow();
    await expect(prisma.invoiceLine.deleteMany({ where: { invoiceId: invoice.id } })).rejects.toThrow();
    await expect(
      prisma.salesOrder.updateMany({ where: { id: invoice.order.id }, data: { note: "Changed" } }),
    ).rejects.toThrow("approved order");
  });
});

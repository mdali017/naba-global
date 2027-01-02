import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, today } from "../../lib/dates.js";
import { prisma } from "../../lib/prisma.js";
import { closePrinter } from "../../services/print/pdf.service.js";
import { startPrint } from "../../services/print/layout.js";
import { signInAs } from "../../testing/client.js";
import { createFactory, type Factory } from "../../testing/factory.js";
import { createTestCompany, tinyPng } from "../../testing/fixtures.js";
import { readRows } from "../../testing/sheets.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { printOrder } from "./order.print.js";

let f: Factory;
let stranger: Awaited<ReturnType<typeof signInAs>>;
beforeAll(async () => {
  f = await createFactory("Purchase");
  stranger = await signInAs((await createTestCompany("Purchase 2")).admin.email);
});
afterAll(async () => {
  await closePrinter();
  await f.expectBooksToAgree();
});

const codeOf = (res: { body: { error?: { code: string } } }) => res.body.error?.code;

describe("the SRD example", () => {
  it("receives 100 units as 60 and 40, exactly 100 in stock, and billing adds nothing", async () => {
    const supplierId = await f.supplier();
    const item = await f.item();
    const order = await f.approvedOrder(supplierId, [f.lineOf(item, "100", "20")]);

    const first = await f.receive(order, ["60"]);
    expect(await f.stockOf(item.id)).toEqual(["60.0000", "1200.00"]);
    const partly = await f.ok(f.admin.get(`/purchase-orders/${order.id}`));
    expect(partly).toMatchObject({ status: "PARTLY_RECEIVED" });
    expect(partly.lines[0]).toMatchObject({ received: "60.0000", remaining: "40.0000" });

    const second = await f.receive(order, ["40"]);
    expect(await f.stockOf(item.id)).toEqual(["100.0000", "2000.00"]);
    expect((await f.ok(f.admin.get(`/purchase-orders/${order.id}`))).status).toBe("RECEIVED");
    expect(await f.balanceOf("receivedNotInvoiced")).toBe("-2000.00");

    await f.bill(supplierId, [first, second], "2000", { taxAmount: "300" });
    expect(await f.stockOf(item.id)).toEqual(["100.0000", "2000.00"]);
    expect(await f.balanceOf("receivedNotInvoiced")).toBe("0.00");
    expect(await f.balanceOf("inputTax")).toBe("300.00");
    expect(await f.owed(supplierId)).toBe("2300.00");
  });
});

describe("purchase orders", () => {
  it("add up discount, tax and landed cost, and share the landed cost by value", async () => {
    const [a, b] = [await f.item(), await f.item("PACKAGING")];
    const order = await f.approvedOrder(
      await f.supplier(),
      [
        { ...f.lineOf(a, "10", "100"), discount: "100", taxRate: "15" },
        f.lineOf(b, "3", "100"),
      ],
      { landedCost: "120" },
    );
    expect(order).toMatchObject({ netAmount: "1200.00", taxAmount: "135.00", total: "1455.00" });
    // 120 shared as 900 to 300: 90 and 30. Thirds of 330 add up again after three receipts.
    await f.receive(order, ["10", "1"]);
    await f.receive(order, ["0", "1"]);
    await f.receive(order, ["0", "1"]);
    expect(await f.stockOf(a.id)).toEqual(["10.0000", "990.00"]);
    expect(await f.stockOf(b.id)).toEqual(["3.0000", "330.00"]);
  });

  it("count stock in the item's own unit when bought in a larger one", async () => {
    const item = await f.item();
    const carton = (await f.ok(f.admin.post("/masters/unit", { name: "Carton" }))).id;
    await prisma.itemUnit.create({
      data: { companyId: f.companyId, itemId: item.id, unitId: carton, factor: "12" },
    });
    const line = { itemId: item.id, unitId: carton, quantity: "5", unitCost: "240" };
    await f.receive(await f.approvedOrder(await f.supplier(), [line]), ["5"]);
    expect(await f.stockOf(item.id)).toEqual(["60.0000", "1200.00"]);

    const wrong = { ...line, unitId: randomUUID() };
    const body = f.orderBody(await f.supplier(), [wrong]);
    expect((await f.admin.post("/purchase-orders", body)).status).toBe(422);
  });

  it("go through draft, approval and back, and cannot be changed after that", async () => {
    const item = await f.item();
    const supplierId = await f.supplier();
    const body = f.orderBody(supplierId, [f.lineOf(item, "5", "10")]);
    const { id } = await f.ok(f.admin.post("/purchase-orders", body));
    const act = (path: string, extra = {}) => f.admin.post(`/purchase-orders/${id}/${path}`, extra);

    expect(codeOf(await act("approve"))).toBe("WRONG_STATUS");
    await f.ok(act("submit"));
    expect((await act("send-back")).status).toBe(422);
    await f.ok(act("send-back", { reason: "Price is too high" }));
    const { id: _id, ...change } = f.orderBody(supplierId, [f.lineOf(item, "5", "9")]);
    await f.ok(f.admin.patch(`/purchase-orders/${id}`, change) as never);
    await f.ok(act("submit"));
    await f.ok(act("approve"));
    expect(codeOf(await f.admin.patch(`/purchase-orders/${id}`, change))).toBe("WRONG_STATUS");
    await f.ok(act("cancel", { reason: "Not needed any more" }));
    expect(codeOf(await act("submit"))).toBe("WRONG_STATUS");
  });

  it("close with a reason when the rest will not come", async () => {
    const item = await f.item();
    const order = await f.approvedOrder(await f.supplier(), [f.lineOf(item, "10", "5")]);
    await f.receive(order, ["4"]);
    const reason = { reason: "Supplier has no more" };
    expect(codeOf(await f.admin.post(`/purchase-orders/${order.id}/cancel`, reason))).toBe("WRONG_STATUS");
    await f.ok(f.admin.post(`/purchase-orders/${order.id}/close`, reason));
    const more = {
      id: randomUUID(),
      orderId: order.id,
      date: today(),
      lines: [{ orderLineId: order.lines[0].id, accepted: "1" }],
    };
    expect(codeOf(await f.store.post("/goods-receipts", more))).toBe("WRONG_STATUS");
  });

  it("are saved once when the app sends them twice", async () => {
    const body = f.orderBody(await f.supplier(), [f.lineOf(await f.item(), "1", "1")]);
    const [first, second] = [
      await f.ok(f.admin.post("/purchase-orders", body)),
      await f.ok(f.admin.post("/purchase-orders", body)),
    ];
    expect(second).toEqual(first);
    expect(await prisma.purchaseOrder.count({ where: { id: body.id } })).toBe(1);
  });

  it("can be exported by those who may, with the filters of the list", async () => {
    const supplierId = await f.supplier({ name: "Only this one" });
    await f.approvedOrder(supplierId, [f.lineOf(await f.item(), "2", "50.25")]);
    const file = await f.admin.download(`/purchase-orders/export?supplierId=${supplierId}`);
    const rows = await readRows(file.body);
    expect(rows.at(-1)).toEqual(expect.arrayContaining(["Only this one", "Approved", 100.5]));
    expect(rows.filter((row) => String(row[0]).startsWith("PO-"))).toHaveLength(1);
    expect((await f.store.get("/purchase-orders/export")).status).toBe(403);
  });

  it("are printed for the supplier once approved, in both languages", async () => {
    const supplierId = await f.supplier({
      name: "ক্ষুদ্র <b>সাপ্লায়ার</b>",
      address: "Example Road, Dhaka",
      mobile: "01700000000",
    });
    const [a, b] = [await f.item(), await f.item("PACKAGING")];
    const lines = [
      { ...f.lineOf(a, "1000", "123.4567"), discount: "456.70", taxRate: "15" },
      f.lineOf(b, "3", "100"),
    ];
    const extra = { landedCost: "700", note: "Before noon" };
    const body = f.orderBody(supplierId, lines, extra);
    await f.ok(f.admin.post("/purchase-orders", body));
    const path = `/purchase-orders/${body.id}`;
    expect(codeOf(await f.admin.get(`${path}/pdf`))).toBe("WRONG_STATUS");
    await f.ok(f.admin.post(`${path}/submit`));
    expect(codeOf(await f.admin.get(`${path}/pdf`))).toBe("WRONG_STATUS");
    await f.ok(f.admin.post(`${path}/approve`));

    for (const language of ["en", "bn"]) {
      const res = await f.admin.download(`${path}/pdf?language=${language}`);
      expect(res.status).toBe(200);
      expect(res.headers["content-type"]).toBe("application/pdf");
      expect(res.body.subarray(0, 5).toString()).toBe("%PDF-");
    }
    expect((await f.store.download(`${path}/pdf`)).status).toBe(200);
    expect((await f.sales.get(`${path}/pdf`)).status).toBe(403);
    expect((await stranger.get(`${path}/pdf`)).status).toBe(404);

    const textFor = async (permissions: string[], language: "en" | "bn") => {
      const auth = { companyId: f.companyId, permissions } as unknown as AuthContext;
      const { page } = await printOrder(auth, body.id, await startPrint(f.companyId, language));
      return page.text.slice(page.text.indexOf("<body>"));
    };
    // 1,000 at 123.4567 is 1,23,456.70. Less 456.70 is 1,23,000, and 15% of that is 18,450.
    const paper = await textFor(["cost.view"], "en");
    for (const text of [
      "123.4567", "1,41,450.00", "৳1,23,756.70", "− ৳456.70", "৳18,450.00", "৳700.00", "৳1,42,450.00",
      "ক্ষুদ্র &lt;b&gt;সাপ্লায়ার&lt;/b&gt;", "Example Road, Dhaka", "01700000000", "Before noon",
    ]) expect(paper).toContain(text);
    expect(await textFor(["cost.view"], "bn")).toContain("৳১,৪২,৪৫০.০০");

    // The store sees what comes, and not what it costs.
    const list = await textFor([], "en");
    expect(list).toContain("1,000 ");
    expect(list).not.toMatch(/৳|123\.4567|Unit price|Amount|Total/);

    await f.ok(f.admin.post(`${path}/cancel`, { reason: "Not needed any more" }));
    expect(codeOf(await f.admin.get(`${path}/pdf`))).toBe("WRONG_STATUS");
  }, 60_000);

  it("refuse what makes no sense", async () => {
    const item = await f.item();
    const supplierId = await f.supplier();
    const line = f.lineOf(item, "1", "10");
    for (const [lines, extra] of [
      [[]],
      [[line, line]],
      [[{ ...line, quantity: "0" }]],
      [[{ ...line, discount: "11" }]],
      [[{ ...line, taxRate: "101" }]],
      [[line], { date: addDays(today(), 1) }],
      [[line], { supplierId: randomUUID() }],
    ] as [typeof line[], object?][]) {
      const res = await f.admin.post("/purchase-orders", f.orderBody(supplierId, lines, extra));
      expect(res.status, JSON.stringify([lines, extra])).toBe(422);
    }
  });
});

describe("goods receipts", () => {
  it("bring only accepted goods into stock and never more than ordered", async () => {
    const item = await f.item();
    const order = await f.approvedOrder(await f.supplier(), [f.lineOf(item, "10", "7")]);
    const lines = [{ orderLineId: order.lines[0].id, accepted: "7", damaged: "2", rejected: "1" }];
    await f.receive(order, [], { lines });
    expect(await f.stockOf(item.id)).toEqual(["7.0000", "49.00"]);

    const more = { id: randomUUID(), orderId: order.id, date: today() };
    const tooMany = [{ orderLineId: order.lines[0].id, accepted: "3.0001" }];
    const refused = await f.store.post("/goods-receipts", { ...more, lines: tooMany });
    expect(codeOf(refused)).toBe("EXCEEDS_ORDER");
    expect(refused.body.error.details).toMatchObject({ remaining: "3.0000" });
  });

  it("check again when they are posted, because another one may have been faster", async () => {
    const item = await f.item();
    const order = await f.approvedOrder(await f.supplier(), [f.lineOf(item, "10", "1")]);
    const draft = {
      id: randomUUID(),
      orderId: order.id,
      date: today(),
      lines: [{ orderLineId: order.lines[0].id, accepted: "8" }],
    };
    await f.ok(f.store.post("/goods-receipts", draft));
    await f.receive(order, ["5"]);
    expect(codeOf(await f.store.post(`/goods-receipts/${draft.id}/post`))).toBe("EXCEEDS_ORDER");
    expect(await f.stockOf(item.id)).toEqual(["5.0000", "5.00"]);
    await f.ok(f.store.post(`/goods-receipts/${draft.id}/cancel`));
  });

  it("post once, however often the button is pressed", async () => {
    const item = await f.item();
    const receipt = await f.buy(item, "3", "10");
    expect(codeOf(await f.store.post(`/goods-receipts/${receipt}/post`))).toBe("WRONG_STATUS");
    expect(await f.stockOf(item.id)).toEqual(["3.0000", "30.00"]);
  });

  it("can be reversed with a reason while nothing is built on them", async () => {
    const item = await f.item();
    const supplierId = await f.supplier();
    const order = await f.approvedOrder(supplierId, [f.lineOf(item, "10", "7")]);
    const receipt = await f.receive(order, ["10"]);
    const reverse = (id: string) =>
      f.admin.post(`/goods-receipts/${id}/reverse`, { reason: "Wrong truck" });
    expect((await f.store.post(`/goods-receipts/${receipt}/reverse`, { reason: "x x" })).status).toBe(403);
    await f.ok(reverse(receipt));
    expect(await f.stockOf(item.id)).toEqual(["0.0000", "0.00"]);
    expect((await f.ok(f.admin.get(`/purchase-orders/${order.id}`))).status).toBe("APPROVED");

    const again = await f.receive(order, ["10"]);
    const bill = await f.bill(supplierId, [again], "70");
    expect(codeOf(await reverse(again))).toBe("HAS_BILL");
    await f.ok(f.admin.post(`/supplier-bills/${bill}/reverse`, { reason: "Wrong bill" }));
    const waste = {
      id: randomUUID(),
      type: "WRITE_OFF",
      date: today(),
      reason: "Bags were wet",
      lines: [{ itemId: item.id, quantity: "1" }],
    };
    await f.ok(f.admin.post("/inventory/adjustments", waste));
    await f.ok(f.admin.post(`/inventory/adjustments/${waste.id}/submit`));
    await f.ok(f.admin.post(`/inventory/adjustments/${waste.id}/approve`));
    expect(codeOf(await reverse(again))).toBe("INSUFFICIENT_STOCK");
  });
});

describe("supplier bills", () => {
  it("take an invoice number once per supplier, in any letter case", async () => {
    const supplierId = await f.supplier();
    const item = await f.item();
    const [one, two] = [await f.buy(item, "1", "5", supplierId), await f.buy(item, "1", "5", supplierId)];
    const first = f.billBody(supplierId, [one], "5", { invoiceNumber: "abc-1" });
    await f.ok(f.accounts.post("/supplier-bills", first));
    const twice = f.billBody(supplierId, [two], "5", { invoiceNumber: "ABC-1" });
    expect(codeOf(await f.accounts.post("/supplier-bills", twice))).toBe("INVOICE_TAKEN");
    const same = f.billBody(supplierId, [one], "5");
    expect(codeOf(await f.accounts.post("/supplier-bills", same))).toBe("HAS_BILL");

    await f.ok(f.accounts.post(`/supplier-bills/${first.id}/cancel`));
    await f.ok(f.accounts.post("/supplier-bills", { ...twice, receiptIds: [one, two], netAmount: "10" }));
  });

  it("book another price than ordered as a difference, not into stock", async () => {
    const supplierId = await f.supplier();
    const item = await f.item();
    const before = Number(await f.balanceOf("purchaseDifferences"));
    await f.bill(supplierId, [await f.buy(item, "10", "10", supplierId)], "112.50");
    await f.bill(supplierId, [await f.buy(item, "10", "10", supplierId)], "95");
    expect(await f.stockOf(item.id)).toEqual(["20.0000", "200.00"]);
    expect(Number(await f.balanceOf("purchaseDifferences")) - before).toBeCloseTo(7.5, 2);
    expect(await f.owed(supplierId)).toBe("207.50");
  });

  it("refuse receipts of another supplier and a due date before the bill", async () => {
    const receipt = await f.buy(await f.item(), "1", "5");
    const other = f.billBody(await f.supplier(), [receipt], "5");
    expect(codeOf(await f.accounts.post("/supplier-bills", other))).toBe("HAS_BILL");
    const early = { ...other, dueDate: addDays(today(), -1) };
    expect((await f.accounts.post("/supplier-bills", early)).status).toBe(422);
  });
});

describe("supplier payments", () => {
  const cash = async () =>
    (await f.ok(f.accounts.get("/money-accounts") as never)).find(
      (row: { isBuiltIn: boolean }) => row.isBuiltIn,
    ).id as string;
  const pay = async (supplierId: string, amount: string, allocations?: object[]) => {
    const body = {
      id: randomUUID(),
      supplierId,
      date: today(),
      amount,
      method: "CASH",
      accountId: await cash(),
    };
    await f.ok(f.accounts.post("/supplier-payments", body));
    return { id: body.id, res: await f.accounts.post(`/supplier-payments/${body.id}/post`, { allocations }) };
  };
  const openOf = async (supplierId: string) =>
    (await f.ok(f.accounts.get(`/supplier-bills/open/${supplierId}`) as never)).map(
      (row: { billId: string | null; open: string }) => [row.billId, row.open],
    );

  it("pay the oldest first, keep the rest as an advance, and use it for the next bill", async () => {
    const opening = { openingBalance: "50", openingDate: addDays(today(), -60) };
    const supplierId = await f.supplier(opening);
    const item = await f.item();
    const later = await f.bill(supplierId, [await f.buy(item, "1", "100", supplierId)], "100", {
      dueDate: addDays(today(), 20),
    });
    const sooner = await f.bill(supplierId, [await f.buy(item, "1", "30", supplierId)], "30");
    expect(await openOf(supplierId)).toEqual([[null, "50.00"], [sooner, "30.00"], [later, "100.00"]]);

    await f.ok((await pay(supplierId, "100")).res as never);
    expect(await openOf(supplierId)).toEqual([[later, "80.00"]]);
    expect(await f.owed(supplierId)).toBe("80.00");

    const { id } = await pay(supplierId, "200");
    expect(await openOf(supplierId)).toEqual([]);
    expect(await f.owed(supplierId)).toBe("-120.00");
    expect((await f.ok(f.accounts.get(`/supplier-payments/${id}`) as never)).advance).toBe("120.00");

    const next = await f.bill(supplierId, [await f.buy(item, "1", "70", supplierId)], "70");
    await f.ok(f.accounts.post(`/supplier-payments/${id}/use-advance`, {}));
    expect(await openOf(supplierId)).toEqual([]);
    expect(await f.owed(supplierId)).toBe("-50.00");
    expect((await f.ok(f.accounts.get(`/supplier-bills/${next}`) as never)).paid).toBe("70.00");

    const reason = { reason: "Cheque was never handed over" };
    expect(codeOf(await f.admin.post(`/supplier-bills/${next}/reverse`, reason))).toBe("HAS_PAYMENTS");
    expect((await f.accounts.post(`/supplier-payments/${id}/reverse`, reason)).status).toBe(403);
    await f.ok(f.admin.post(`/supplier-payments/${id}/reverse`, reason));
    expect(await openOf(supplierId)).toEqual([[next, "70.00"], [later, "80.00"]]);
    expect(await f.owed(supplierId)).toBe("150.00");
  });

  it("cannot pay a bill for more than is open, or more than the payment", async () => {
    const supplierId = await f.supplier();
    const bill = await f.bill(supplierId, [await f.buy(await f.item(), "1", "100", supplierId)], "100");
    const tooMuch = await pay(supplierId, "500", [{ billId: bill, amount: "100.01" }]);
    expect(codeOf(tooMuch.res)).toBe("EXCEEDS_DUE");
    const tooLittle = await pay(supplierId, "50", [{ billId: bill, amount: "60" }]);
    expect(codeOf(tooLittle.res)).toBe("EXCEEDS_DUE");
    const other = await f.bill(await f.supplier(), [await f.buy(await f.item(), "1", "9")], "9").catch(() => null);
    expect(other).toBeNull();
    expect(await f.owed(supplierId)).toBe("100.00");
  });

  it("need an account that fits the method, such as a bank for a cheque", async () => {
    await f.ok(f.admin.post("/money-accounts", { name: "Example Bank", kind: "BANK" }));
    const twice = await f.admin.post("/money-accounts", { name: "example bank", kind: "BANK" });
    expect(codeOf(twice)).toBe("NAME_TAKEN");
    const list = await f.ok(f.accounts.get("/money-accounts") as never);
    const bank = list.find((row: { name: string }) => row.name === "Example Bank");
    expect(bank).toMatchObject({ code: "1001", kind: "BANK", isBuiltIn: false });

    const supplierId = await f.supplier();
    const body = { supplierId, date: today(), amount: "10", method: "CHEQUE" };
    const send = async (accountId: string) =>
      f.accounts.post("/supplier-payments", { ...body, id: randomUUID(), accountId });
    expect((await send(await cash())).status).toBe(422);
    const { id } = await f.ok(send(bank.id) as never);
    await f.ok(f.accounts.post(`/supplier-payments/${id}/post`, {}));
    expect(await f.owed(supplierId)).toBe("-10.00");
    expect((await f.sales.get("/money-accounts")).status).toBe(200);
    expect((await f.store.get("/money-accounts")).status).toBe(403);
  });
});

describe("purchase returns", () => {
  const giveBack = async (receiptId: string, quantity: string) => {
    const receipt = await f.ok(f.admin.get(`/goods-receipts/${receiptId}`) as never);
    const body = {
      id: randomUUID(),
      receiptId,
      date: today(),
      reason: "Wrong colour",
      lines: [{ receiptLineId: receipt.lines[0].id, quantity }],
    };
    const created = await f.store.post("/purchase-returns", body);
    if (created.status !== 201) return { id: body.id, res: created };
    return { id: body.id, res: await f.admin.post(`/purchase-returns/${body.id}/post`) };
  };

  it("before the bill lower what will be billed", async () => {
    const supplierId = await f.supplier();
    const item = await f.item();
    const receipt = await f.buy(item, "10", "12", supplierId);
    await f.ok((await giveBack(receipt, "4")).res as never);
    expect(await f.stockOf(item.id)).toEqual(["6.0000", "72.00"]);
    const list = await f.ok(f.accounts.get("/goods-receipts?unbilled=true&pageSize=100") as never);
    expect(list.find((row: { id: string }) => row.id === receipt)).toMatchObject({
      value: "120.00",
      openValue: "72.00",
    });
    await f.bill(supplierId, [receipt], "72");
    expect(await f.owed(supplierId)).toBe("72.00");
  });

  it("after the bill lower what we owe, VAT included, at the price of the bill", async () => {
    const supplierId = await f.supplier();
    const item = await f.item();
    const receipt = await f.buy(item, "10", "100", supplierId);
    const bill = await f.bill(supplierId, [receipt], "1100", { taxAmount: "165" });
    const { id, res } = await giveBack(receipt, "2");
    await f.ok(res as never);
    expect(await f.stockOf(item.id)).toEqual(["8.0000", "800.00"]);
    // Two of ten units of a bill of 1100 with 165 VAT.
    expect(await f.owed(supplierId)).toBe("1012.00");
    expect(await f.ok(f.accounts.get(`/supplier-bills/${bill}`) as never)).toMatchObject({
      returned: "253.00",
      open: "1012.00",
    });
    const reason = { reason: "They came back after all" };
    expect(codeOf(await f.admin.post(`/supplier-bills/${bill}/reverse`, reason))).toBe("DEPENDS_ON_LATER");
    await f.ok(f.admin.post(`/purchase-returns/${id}/reverse`, reason));
    expect(await f.stockOf(item.id)).toEqual(["10.0000", "1000.00"]);
    expect(await f.owed(supplierId)).toBe("1265.00");
  });

  it("refuse more than was received, or more than is still in stock", async () => {
    const item = await f.item();
    const receipt = await f.buy(item, "5", "10");
    await f.ok((await giveBack(receipt, "3")).res as never);
    expect(codeOf((await giveBack(receipt, "2.5")).res)).toBe("EXCEEDS_RECEIVED");
    const writeOff = {
      id: randomUUID(),
      type: "WRITE_OFF",
      date: today(),
      reason: "Broken",
      lines: [{ itemId: item.id, quantity: "1" }],
    };
    await f.ok(f.admin.post("/inventory/adjustments", writeOff));
    await f.ok(f.admin.post(`/inventory/adjustments/${writeOff.id}/submit`));
    await f.ok(f.admin.post(`/inventory/adjustments/${writeOff.id}/approve`));
    expect(codeOf((await giveBack(receipt, "2")).res)).toBe("INSUFFICIENT_STOCK");
  });
});

describe("who may do what", () => {
  it("keeps sales out, shows the store no prices, and lets accounts not approve", async () => {
    const item = await f.item();
    const supplierId = await f.supplier();
    const order = await f.approvedOrder(supplierId, [f.lineOf(item, "10", "987.65")]);
    const receipt = await f.receive(order, ["10"]);
    for (const path of ["/purchase-orders", "/goods-receipts", "/supplier-bills", "/supplier-payments"]) {
      expect((await f.sales.get(path)).status, path).toBe(403);
    }
    for (const path of [
      "/purchase-orders",
      `/purchase-orders/${order.id}`,
      "/goods-receipts",
      `/goods-receipts/${receipt}`,
      "/inventory",
      `/inventory/card/${item.id}`,
    ]) {
      const res = await f.store.get(path);
      expect(res.status, path).toBe(200);
      expect(res.text, path).not.toMatch(/987\.65|9876\.50|unitCost|"value"|"total":"|averageCost|netAmount/);
    }
    expect((await f.store.get("/supplier-bills")).status).toBe(403);
    expect((await f.store.post(`/purchase-orders/${order.id}/approve`)).status).toBe(403);
    expect((await f.accounts.post(`/purchase-orders/${order.id}/approve`)).status).toBe(403);
  });

  it("hides everything from another company", async () => {
    const supplierId = await f.supplier();
    const item = await f.item();
    const receipt = await f.buy(item, "1", "10", supplierId);
    const bill = await f.bill(supplierId, [receipt], "10");
    const { order } = await f.ok(f.admin.get(`/goods-receipts/${receipt}`) as never);
    const reason = { reason: "Not mine at all" };
    for (const path of [
      `/purchase-orders/${order.id}`,
      `/goods-receipts/${receipt}`,
      `/supplier-bills/${bill}`,
      `/inventory/card/${item.id}`,
    ]) {
      expect((await stranger.get(path)).status, path).toBe(404);
    }
    expect((await stranger.post(`/goods-receipts/${receipt}/reverse`, reason)).status).toBe(404);
    expect((await stranger.post(`/supplier-bills/${bill}/reverse`, reason)).status).toBe(404);
    const theirs = await f.ok(stranger.get("/purchase-orders") as never);
    expect(theirs).toEqual([]);
    const body = f.orderBody(supplierId, [f.lineOf(item, "1", "1")]);
    expect((await stranger.post("/purchase-orders", body)).status).toBe(422);
  });

  it("does not let anything be changed behind the app's back", async () => {
    const receipt = await f.buy(await f.item(), "1", "10");
    const where = { companyId_id: { companyId: f.companyId, id: receipt } };
    await expect(prisma.goodsReceipt.update({ where, data: { note: "x" } })).rejects.toThrow(/cannot be changed/);
    await expect(prisma.goodsReceipt.delete({ where })).rejects.toThrow(/cannot be deleted/);
  });

  it("keeps files with the document, and only of that document", async () => {
    const item = await f.item();
    const order = await f.approvedOrder(await f.supplier(), [f.lineOf(item, "1", "1")]);
    const path = `/purchase-orders/${order.id}/files`;
    expect((await f.admin.upload("post", `${path}?name=offer.png`, tinyPng)).status).toBe(204);
    const pdf = Buffer.from("%PDF-1.4 test");
    expect((await f.admin.upload("post", `${path}?name=offer.pdf`, pdf)).status).toBe(204);
    const html = Buffer.from("<script>alert(1)</script>");
    expect((await f.admin.upload("post", `${path}?name=offer.pdf`, html)).status).toBe(415);

    const files = await f.ok(f.admin.get(path) as never);
    expect(files.map((file: { name: string }) => file.name)).toEqual(["offer.png", "offer.pdf"]);
    const shown = await f.admin.get(`${path}/${files[0].fileId}`);
    expect(shown.body).toEqual(tinyPng);
    expect(shown.get("Content-Security-Policy")).toContain("sandbox");
    expect((await stranger.get(`${path}/${files[0].fileId}`)).status).toBe(404);
    const elsewhere = await f.approvedOrder(await f.supplier(), [f.lineOf(item, "1", "1")]);
    const wrongPlace = `/purchase-orders/${elsewhere.id}/files/${files[0].fileId}`;
    expect((await f.admin.get(wrongPlace)).status).toBe(404);
    expect(codeOf(await f.admin.delete(`${path}/${files[0].fileId}`))).toBe("WRONG_STATUS");
  });
});

describe("simple direct purchase", () => {
  it("buys directly with stock-in, supplier bill, partial payment, follow-up pay, and summary", async () => {
    const tag = randomUUID().slice(0, 8);
    const a = await f.item("RAW_MATERIAL");
    const b = await f.item("PACKAGING");
    await prisma.item.update({
      where: { id: a.id },
      data: { name: `Direct Resin ${tag}`, sku: `DR-${tag}` },
    });
    const supplierId = await f.supplier();
    const cashId = (await f.ok(f.admin.get("/money-accounts")))[0].id as string;
    const grniBefore = await f.balanceOf("receivedNotInvoiced");
    const directId = randomUUID();

    // Buy directly: 10 x 50 + 5 x 20 + 10 landed cost = 610 total; pay 250 now -> 360 due
    const created = await f.ok(
      f.admin.post("/purchase-orders/direct", {
        id: directId,
        supplierId,
        date: today(),
        invoiceNumber: `MEMO-${tag}`,
        landedCost: "10",
        note: "Direct factory purchase",
        lines: [
          { itemId: a.id, unitId: a.unitId, quantity: "10", unitCost: "50", discount: "0", taxRate: "0" },
          { itemId: b.id, unitId: b.unitId, quantity: "5", unitCost: "20", discount: "0", taxRate: "0" },
        ],
        payment: {
          amount: "250",
          method: "CASH",
          accountId: cashId,
        },
      }),
    );
    expect(created.id).toBe(directId);

    // Stock immediately updated (500 + 100 = 600 + 10 landed cost = 610 total stock value)
    const [qtyA, valA] = await f.stockOf(a.id);
    const [qtyB, valB] = await f.stockOf(b.id);
    expect(qtyA).toBe("10.0000");
    expect(qtyB).toBe("5.0000");
    expect(Number(valA) + Number(valB)).toBeCloseTo(610, 2);

    // GRNI unchanged (cleared to 0 net for this direct purchase); supplier owed is 360
    expect(await f.balanceOf("receivedNotInvoiced")).toBe(grniBefore);
    expect(await f.owed(supplierId)).toBe("360.00");

    // Product search & paymentStatus / lines returned on list
    const list = await f.ok(f.admin.get(`/purchase-orders?supplierId=${supplierId}&search=DR-${tag}`));
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      id: directId,
      status: "RECEIVED",
      paymentStatus: "PARTIAL",
      hasBill: true,
      total: "610.00",
      paidAmount: "250.00",
      dueAmount: "360.00",
    });
    expect(list[0].lines).toHaveLength(2);

    // Summary matches
    const summary = await f.ok(f.admin.get(`/purchase-orders/summary?supplierId=${supplierId}`));
    expect(summary).toMatchObject({
      totalPurchases: 1,
      paidCount: 0,
      partialCount: 1,
      dueCount: 0,
      purchasesWithDueCount: 1,
      totalAmount: "610.00",
      totalPaid: "250.00",
      totalDue: "360.00",
    });

    // Follow-up payment settles the remaining 360
    await f.ok(
      f.admin.post(`/purchase-orders/${directId}/pay`, {
        id: randomUUID(),
        amount: "360",
        method: "CASH",
        accountId: cashId,
        date: today(),
      }),
    );
    expect(await f.owed(supplierId)).toBe("0.00");
    const detail = await f.ok(f.admin.get(`/purchase-orders/${directId}`));
    expect(detail).toMatchObject({
      paymentStatus: "PAID",
      paidAmount: "610.00",
      dueAmount: "0.00",
    });
    expect(detail.payments).toHaveLength(2);

    // Store role without cost.view cannot call /direct or /summary
    expect((await f.store.get("/purchase-orders/summary")).status).toBe(403);
    expect(
      (
        await f.store.post("/purchase-orders/direct", {
          id: randomUUID(),
          supplierId,
          date: today(),
          lines: [{ itemId: a.id, unitId: a.unitId, quantity: "1", unitCost: "10" }],
        })
      ).status,
    ).toBe(403);
  });
});

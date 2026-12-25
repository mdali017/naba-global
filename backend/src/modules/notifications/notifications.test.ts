import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { addDays, today } from "../../lib/dates.js";
import { prisma } from "../../lib/prisma.js";
import { call, signInAs } from "../../testing/client.js";
import { createTestCompany, createTestUser } from "../../testing/fixtures.js";
import { createMarket, type Market } from "../../testing/market.js";

type Client = Market["admin"];
type Notices = Record<string, number>;

let m: Market;
let stranger: Client;
let lateDealer: string;

async function notices(by: Client = m.admin): Promise<Notices> {
  const rows: { key: string; count: number }[] = await m.ok(by.get("/notifications"));
  return Object.fromEntries(rows.map(({ key, count }) => [key, count]));
}

/** The list that each notice leads to, as the web app opens it. */
const lists: Record<string, string> = {
  overdue: "/receivables?state=overdue",
  lowStock: "/inventory?low=true",
  orders: "/orders?status=PENDING",
  deliveries: "/orders?open=true",
  payments: "/payments?status=CLAIMED",
  cheques: "/payments?status=PENDING_CLEARANCE",
  returns: "/sales-returns?status=PENDING",
  commissions: "/commissions?status=REVIEWED",
  purchaseOrders: "/purchase-orders?status=PENDING",
  adjustments: "/inventory/adjustments?status=PENDING",
  productions: "/production?status=PENDING",
  vouchers: "/accounts/entries?status=PENDING",
};

beforeAll(async () => {
  m = await createMarket("Notices");
  stranger = await signInAs((await createTestCompany("Notices 2")).admin.email);
  const { admin, accounts, store, ok, sell } = m;

  // Dealers: one is late and has to be called, two orders wait, one of three is still to deliver.
  const item = await m.goods("100", { stock: "100" });
  const good = await m.dealer();
  lateDealer = await m.dealer({ openingBalance: "900", openingDate: addDays(today(), -90) });
  const note = { note: "Promised to pay", nextDate: today() };
  await ok(accounts.post(`/receivables/${lateDealer}/follow-ups`, note));
  await ok(accounts.post(`/receivables/${good}/follow-ups`, { ...note, nextDate: addDays(today(), 2) }));
  await m.pendingOrder(good, [sell(item, "1")]);
  await m.pendingOrder(good, [sell(item, "2")]);
  const order = await m.order(good, [sell(item, "10")]);
  await m.deliver(order, ["4"]);
  await m.order(good, [sell(item, "5")]);
  const invoice = await m.invoice(good, [sell(item, "10")]);

  // Money: a claim that accounts has to check, and a cheque at the bank.
  await ok(accounts.post("/payments", m.paymentBody(good, "40")));
  const cheque = m.paymentBody(good, "60", { method: "CHEQUE", accountId: m.bank, reference: "C-1" });
  await ok(accounts.post("/payments", cheque));
  await ok(accounts.post(`/payments/${cheque.id}/post`));

  // One of everything else that someone has to approve.
  const back = {
    id: randomUUID(),
    invoiceId: invoice.id,
    date: today(),
    reason: "Test",
    lines: [{ invoiceLineId: invoice.lines[0].id, good: "1" }],
  };
  await ok(admin.post("/sales-returns", back));
  await ok(admin.post(`/sales-returns/${back.id}/submit`));

  await m.settings({ commissionEnabled: true });
  const rule = { name: "3%", period: "INVOICE", basis: "NET_SALES", kind: "PERCENT", value: "3" };
  await ok(admin.post("/pricing/commission-rules", { ...rule, startsOn: today() }));
  await ok(admin.post("/commissions/work-out"));
  const [commission] = await ok(admin.get("/commissions"));
  await ok(admin.post(`/commissions/${commission.id}/review`));

  const resin = await m.item("RAW_MATERIAL");
  const coat = await m.item("FINISHED_GOOD");
  await prisma.item.updateMany({ where: { id: { in: [resin.id, coat.id] } }, data: { minStock: "5" } });
  const purchase = m.orderBody(good, []);
  Object.assign(purchase, {
    supplierId: await m.supplier(),
    dealerId: undefined,
    lines: [m.lineOf(resin, "10", "20")],
  });
  await ok(admin.post("/purchase-orders", purchase));
  await ok(admin.post(`/purchase-orders/${purchase.id}/submit`));

  const count = {
    id: randomUUID(),
    type: "COUNT",
    date: today(),
    reason: "Test",
    lines: [{ itemId: item.id, quantity: "70" }],
  };
  await ok(store.post("/inventory/adjustments", count));
  await ok(store.post(`/inventory/adjustments/${count.id}/submit`));

  const production = {
    id: randomUUID(),
    date: today(),
    outputItemId: coat.id,
    goodQuantity: "1",
    lines: [{ itemId: resin.id, unitId: resin.unitId, quantity: "1" }],
  };
  await ok(store.post("/production", production));
  await ok(store.post(`/production/${production.id}/submit`));

  const { id: otherAccountId } = await prisma.account.findFirstOrThrow({
    where: { companyId: m.companyId, systemKey: "otherExpenses" },
  });
  const expense = { id: randomUUID(), type: "EXPENSE", date: today(), title: "Test", amount: "5" };
  await ok(accounts.post("/accounts/entries", { ...expense, accountId: m.cash, otherAccountId }));
}, 60_000);

describe("notices", () => {
  it("tell the owner about everything that waits, with the number the list has", async () => {
    const mine = await notices();
    expect(mine).toEqual({
      overdue: 1,
      followUps: 1,
      lowStock: 2,
      orders: 2,
      deliveries: 2,
      payments: 1,
      cheques: 1,
      returns: 1,
      commissions: 1,
      purchaseOrders: 1,
      adjustments: 1,
      productions: 1,
      vouchers: 1,
    });
    for (const [key, path] of Object.entries(lists)) {
      const res = await m.admin.get(path);
      expect(res.body.meta?.total, `${key}: ${path}`).toBe(mine[key]);
    }
    expect((await m.admin.get("/receivables")).body.meta.followUpsDue).toBe(mine.followUps);
  });

  it("go to the people who can do something about it", async () => {
    expect(Object.keys(await notices(m.accounts)).sort()).toEqual(
      ["cheques", "followUps", "lowStock", "orders", "overdue", "payments", "vouchers"],
    );
    expect(await notices(m.store)).toEqual({ lowStock: 2, deliveries: 2 });
    for (const [client, keys] of [
      [m.accounts, ["overdue", "lowStock", "orders", "payments", "cheques", "vouchers"]],
      [m.store, ["lowStock", "deliveries"]],
    ] as const) {
      const mine = await notices(client);
      for (const key of keys) {
        expect((await client.get(lists[key]!)).body.meta?.total, key).toBe(mine[key]);
      }
    }
  });

  it("show sales people only what is about their own dealers", async () => {
    const user = await createTestUser(m.companyId, "sales");
    const client = await signInAs(user.email);
    expect(await notices(client)).toEqual({ lowStock: 1 });
    await prisma.dealer.update({ where: { id: lateDealer }, data: { salesExecutiveId: user.id } });
    expect(await notices(client)).toEqual({ lowStock: 1, overdue: 1, followUps: 1 });
    // Raw materials are not theirs to see, so the empty one is not in their count either.
    expect((await client.get(lists.lowStock!)).body.meta.total).toBe(1);
  });

  it("are gone for everyone once the work is done", async () => {
    const [order] = await m.ok(m.admin.get(lists.orders!));
    await m.ok(m.admin.post(`/orders/${order.id}/approve`));
    const [claim] = await m.ok(m.admin.get(lists.payments!));
    await m.ok(m.accounts.post(`/payments/${claim.id}/post`));
    const [voucher] = await m.ok(m.admin.get(lists.vouchers!));
    await m.ok(m.accounts.post(`/accounts/entries/${voucher.id}/approve`));
    await m.pay(lateDealer, "900");
    const mine = await notices();
    expect(mine).toMatchObject({ orders: 1, deliveries: 3 });
    for (const key of ["payments", "vouchers", "overdue"]) expect(mine).not.toHaveProperty(key);
    expect(await notices(m.accounts)).toMatchObject({ orders: 1 });
  });

  it("never cross companies, and need someone who is signed in", async () => {
    expect(await notices(stranger)).toEqual({});
    expect((await call("get", "/notifications")).status).toBe(401);
    expect((await call("get", "/dashboard")).status).toBe(401);
  });
});

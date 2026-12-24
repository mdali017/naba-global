import { randomUUID } from "node:crypto";
import { expect } from "vitest";
import { type AccountKey, builtInAccounts, stockAccounts } from "../config/accounts.js";
import type { ItemType } from "../generated/prisma/enums.js";
import { today } from "../lib/dates.js";
import { Decimal } from "../lib/money.js";
import { prisma } from "../lib/prisma.js";
import { signInAs } from "./client.js";
import { createTestCompany, createTestItem, createTestUser } from "./fixtures.js";

type Client = Awaited<ReturnType<typeof signInAs>>;
type OrderLine = { itemId: string; quantity: string; unitCost: string } & Record<string, unknown>;

/** A company with its people signed in, and short ways to buy, count and make things. */
export async function createFactory(name: string) {
  const { company, admin: adminUser } = await createTestCompany(name);
  const companyId = company.id;
  const admin = await signInAs(adminUser.email);
  const accounts = await signInAs((await createTestUser(companyId, "accounts")).email);
  const store = await signInAs((await createTestUser(companyId, "factory")).email);
  const sales = await signInAs((await createTestUser(companyId, "sales")).email);

  /** Expects success and returns the data, so a failure shows the answer of the API. */
  const ok = async (request: ReturnType<Client["post"]>) => {
    const res = await request;
    expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
    return res.body.data;
  };
  const item = async (type: ItemType = "RAW_MATERIAL") => createTestItem(companyId, { type });
  const supplier = async (extra: object = {}) =>
    (await ok(admin.post("/suppliers", { name: "Example Supplier", paymentDays: 30, ...extra })))
      .id as string;

  const orderBody = (supplierId: string, lines: OrderLine[], extra: object = {}) => ({
    id: randomUUID(),
    supplierId,
    date: today(),
    lines,
    ...extra,
  });
  const lineOf = (row: { id: string; unitId: string }, quantity: string, unitCost: string) => ({
    itemId: row.id,
    unitId: row.unitId,
    quantity,
    unitCost,
  });

  async function approvedOrder(supplierId: string, lines: OrderLine[], extra: object = {}) {
    const { id } = await ok(admin.post("/purchase-orders", orderBody(supplierId, lines, extra)));
    await ok(admin.post(`/purchase-orders/${id}/submit`));
    await ok(admin.post(`/purchase-orders/${id}/approve`));
    return ok(admin.get(`/purchase-orders/${id}`));
  }

  /** Receives the given quantities, in the order of the lines. */
  async function receive(
    order: { id: string; lines: { id: string }[] },
    quantities: string[],
    extra: object = {},
  ) {
    const lines = quantities.map((accepted, index) => ({
      orderLineId: order.lines[index]!.id,
      accepted,
    }));
    const body = { id: randomUUID(), orderId: order.id, date: today(), lines, ...extra };
    const { id } = await ok(store.post("/goods-receipts", body));
    await ok(store.post(`/goods-receipts/${id}/post`));
    return id as string;
  }

  /** Buys one item in one go and returns the receipt. */
  async function buy(
    row: { id: string; unitId: string },
    quantity: string,
    unitCost: string,
    supplierId?: string,
  ) {
    const from = supplierId ?? (await supplier());
    return receive(await approvedOrder(from, [lineOf(row, quantity, unitCost)]), [quantity]);
  }

  const billBody = (supplierId: string, receiptIds: string[], netAmount: string, extra = {}) => ({
    id: randomUUID(),
    supplierId,
    receiptIds,
    invoiceNumber: `INV-${randomUUID().slice(0, 8)}`,
    date: today(),
    dueDate: today(),
    netAmount,
    ...extra,
  });
  async function bill(supplierId: string, receiptIds: string[], netAmount: string, extra = {}) {
    const body = billBody(supplierId, receiptIds, netAmount, extra);
    const { id } = await ok(accounts.post("/supplier-bills", body));
    await ok(accounts.post(`/supplier-bills/${id}/post`));
    return id as string;
  }

  const stockOf = async (itemId: string) => {
    const { _sum } = await prisma.stockBalance.aggregate({
      where: { companyId, itemId },
      _sum: { quantity: true, value: true },
    });
    return [(_sum.quantity ?? new Decimal(0)).toFixed(4), (_sum.value ?? new Decimal(0)).toFixed(2)];
  };

  /** Debit less credit of an account, straight from the journals. */
  const balanceOf = async (account: AccountKey) => {
    const { _sum } = await prisma.journalLine.aggregate({
      where: { companyId, account: { systemKey: account } },
      _sum: { debit: true, credit: true },
    });
    return new Decimal(_sum.debit ?? 0).minus(_sum.credit ?? 0).toFixed(2);
  };
  const owed = async (supplierId: string) =>
    (await ok(admin.get(`/suppliers/${supplierId}`))).balance as string;

  /** Whatever happened: the books balance, and the stock accounts agree with the stock itself. */
  async function expectBooksToAgree() {
    const all = await Promise.all(
      (Object.keys(builtInAccounts) as AccountKey[]).map((key) => balanceOf(key)),
    );
    const { _sum } = await prisma.journalLine.aggregate({
      where: { companyId },
      _sum: { debit: true, credit: true },
    });
    expect((_sum.debit ?? new Decimal(0)).toFixed(2)).toBe((_sum.credit ?? new Decimal(0)).toFixed(2));
    expect(all.length).toBeGreaterThan(0);

    for (const [type, account] of Object.entries(stockAccounts)) {
      const stock = await prisma.stockBalance.aggregate({
        where: { companyId, item: { type: type as ItemType } },
        _sum: { value: true },
      });
      expect(await balanceOf(account), account).toBe((stock._sum.value ?? new Decimal(0)).toFixed(2));
    }
    const rows = await prisma.stockBalance.findMany({ where: { companyId } });
    for (const { itemId, quantity, value } of rows) {
      const moved = await prisma.stockMovement.aggregate({
        where: { companyId, itemId },
        _sum: { quantity: true, value: true },
      });
      expect([moved._sum.quantity!.toFixed(4), moved._sum.value!.toFixed(2)]).toEqual([
        quantity.toFixed(4),
        value.toFixed(2),
      ]);
    }
  }

  return {
    companyId,
    adminUser,
    admin,
    accounts,
    store,
    sales,
    ok,
    item,
    supplier,
    orderBody,
    lineOf,
    approvedOrder,
    receive,
    buy,
    billBody,
    bill,
    stockOf,
    balanceOf,
    owed,
    expectBooksToAgree,
  };
}

export type Factory = Awaited<ReturnType<typeof createFactory>>;

import { type AccountKey, stockAccounts } from "../../config/accounts.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { fromDate, toDate, today } from "../../lib/dates.js";
import { AppError } from "../../lib/errors.js";
import { Decimal, moneyText, quantityText, shareOf, sum } from "../../lib/money.js";
import { pageMeta, toSkipTake } from "../../lib/pagination.js";
import { type Db, prisma } from "../../lib/prisma.js";
import { auditChange, type RequestMeta } from "../../services/audit.service.js";
import { createOnce, documentNotFound, lockDocument } from "../../services/document.service.js";
import { itemError } from "../../services/item-error.js";
import { postJournal, reverseSource } from "../../services/ledger.service.js";
import { moveStock, reverseStock } from "../../services/stock.service.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { loadTypes } from "../products/item-units.js";
import { stockCosts } from "../purchase-orders/purchase-orders.math.js";
import { receivedQuantities, refreshStatus } from "../purchase-orders/purchase-orders.service.js";
import type { ListReceiptsQuery, NewReceiptInput, ReceiptInput } from "./goods-receipts.schema.js";

const kind = "goodsReceipt";
const seesCost = (auth: AuthContext) => auth.permissions.includes("cost.view");

const listFields = {
  id: true,
  number: true,
  date: true,
  status: true,
  challanNumber: true,
  order: { select: { id: true, number: true, supplier: { select: { id: true, name: true } } } },
  bill: { select: { id: true, number: true, status: true } },
  lines: { select: { value: true } },
} satisfies Prisma.GoodsReceiptSelect;

export async function listReceipts(auth: AuthContext, query: ListReceiptsQuery) {
  const { search, status, supplierId, unbilled, from, to, sort, order } = query;
  const contains = { contains: search, mode: "insensitive" } as const;
  const where: Prisma.GoodsReceiptWhereInput = {
    companyId: auth.companyId,
    status: unbilled ? "POSTED" : status,
    billId: unbilled ? null : undefined,
    order: { supplierId },
    date: { gte: from && toDate(from), lte: to && toDate(to) },
    OR: search
      ? [
          { number: contains },
          { challanNumber: contains },
          { order: { number: contains } },
          { order: { supplier: { name: contains } } },
        ]
      : undefined,
  };
  const [rows, total] = await Promise.all([
    prisma.goodsReceipt.findMany({
      where,
      select: listFields,
      orderBy: [{ [sort]: order }, { number: order }],
      ...toSkipTake(query),
    }),
    prisma.goodsReceipt.count({ where }),
  ]);
  const returned = await returnedValues(
    prisma,
    auth.companyId,
    rows.map((row) => row.id),
  );
  const data = rows.map(({ lines, date, ...row }) => {
    const value = sum(lines.map((line) => line.value));
    return {
      ...row,
      date: fromDate(date),
      ...(seesCost(auth) && {
        value: moneyText(value),
        /** What a bill for it should be about. */
        openValue: moneyText(value.minus(returned.get(row.id) ?? 0)),
      }),
    };
  });
  return { data, meta: pageMeta(query, total) };
}

/** Value of goods that went back before a bill came, per receipt. */
export async function returnedValues(db: Db, companyId: string, receiptIds: string[]) {
  const rows = await db.purchaseReturn.groupBy({
    by: ["receiptId"],
    where: { companyId, receiptId: { in: receiptIds }, status: "POSTED", billId: null },
    _sum: { netAmount: true },
  });
  return new Map(rows.map((row) => [row.receiptId, new Decimal(row._sum.netAmount ?? 0)]));
}

/** Returned so far per receipt line, in the unit of the order. */
export async function returnedQuantities(db: Db, companyId: string, receiptId: string) {
  const rows = await db.purchaseReturnLine.groupBy({
    by: ["receiptLineId"],
    where: { companyId, return: { receiptId, status: "POSTED" } },
    _sum: { quantity: true },
  });
  return new Map(rows.map((row) => [row.receiptLineId, new Decimal(row._sum.quantity ?? 0)]));
}

export async function getReceipt(auth: AuthContext, id: string) {
  const { companyId } = auth;
  const row = await prisma.goodsReceipt.findFirst({
    where: { companyId, id },
    select: {
      ...listFields,
      note: true,
      lines: {
        select: {
          id: true,
          orderLineId: true,
          accepted: true,
          damaged: true,
          rejected: true,
          value: true,
          item: { select: { id: true, sku: true, name: true } },
          orderLine: { select: { quantity: true, unit: { select: { name: true } } } },
        },
        orderBy: { orderLine: { position: "asc" } },
      },
      returns: {
        select: { id: true, number: true, date: true, status: true },
        orderBy: { number: "asc" },
      },
    },
  });
  if (!row) throw documentNotFound();
  const returned = await returnedQuantities(prisma, companyId, id);
  const { lines, returns, date, ...receipt } = row;
  return {
    ...receipt,
    date: fromDate(date),
    returns: returns.map((entry) => ({ ...entry, date: fromDate(entry.date) })),
    ...(seesCost(auth) && { value: moneyText(sum(lines.map((line) => line.value))) }),
    lines: lines.map(({ accepted, damaged, rejected, value, orderLine, ...line }) => ({
      ...line,
      unit: orderLine.unit,
      ordered: quantityText(orderLine.quantity),
      accepted: quantityText(accepted),
      damaged: quantityText(damaged),
      rejected: quantityText(rejected),
      returned: quantityText(returned.get(line.id) ?? 0),
      ...(seesCost(auth) && { value: moneyText(value) }),
    })),
  };
}

/** The lines of the order that a receipt is about, each with what it may still take. */
async function checkLines(db: Db, companyId: string, orderId: string, lines: ReceiptInput["lines"]) {
  const orderLines = await db.purchaseOrderLine.findMany({
    where: { companyId, orderId },
    orderBy: { position: "asc" },
  });
  const received = await receivedQuantities(db, companyId, orderId);
  for (const line of lines) {
    const orderLine = orderLines.find((item) => item.id === line.orderLineId);
    if (!orderLine) throw new AppError(422, "VALIDATION_FAILED", "Not a line of this order");
    const before = received.get(orderLine.id) ?? new Decimal(0);
    if (before.plus(line.accepted).gt(orderLine.quantity)) {
      throw await itemError(db, companyId, orderLine.itemId, "EXCEEDS_ORDER", "More than was ordered", {
        remaining: quantityText(new Decimal(orderLine.quantity).minus(before)),
      });
    }
  }
  return { orderLines, received };
}

const toLines = (
  companyId: string,
  receiptId: string,
  input: ReceiptInput,
  orderLines: { id: string; itemId: string }[],
) =>
  input.lines.map((line) => ({
    ...line,
    companyId,
    receiptId,
    itemId: orderLines.find((item) => item.id === line.orderLineId)!.itemId,
  }));

const toHeader = ({ date, challanNumber, note }: ReceiptInput) => ({
  date: toDate(date),
  challanNumber,
  note,
});

export function createReceipt(
  auth: AuthContext,
  { id, orderId, ...input }: NewReceiptInput,
  meta: RequestMeta,
) {
  const { companyId, userId } = auth;
  return createOnce(kind, auth, meta, id, async (tx, number) => {
    const order = await lockDocument(
      tx,
      "purchaseOrder",
      companyId,
      orderId,
      "APPROVED",
      "PARTLY_RECEIVED",
    );
    const { orderLines } = await checkLines(tx, companyId, orderId, input.lines);
    await tx.goodsReceipt.create({
      data: { id, companyId, orderId, number, createdBy: userId, ...toHeader(input) },
    });
    await tx.goodsReceiptLine.createMany({ data: toLines(companyId, id, input, orderLines) });
    return { order: order.number, date: input.date };
  });
}

/** Every change of a receipt also locks its order, always the order first. */
async function lockBoth(db: Db, companyId: string, id: string, ...allowed: string[]) {
  const receipt = await db.goodsReceipt.findFirst({
    where: { companyId, id },
    select: { orderId: true },
  });
  if (!receipt) throw documentNotFound();
  await db.$queryRaw`
    SELECT id FROM erp.purchase_orders
    WHERE company_id = ${companyId}::uuid AND id = ${receipt.orderId}::uuid FOR UPDATE`;
  const { number } = await lockDocument(db, kind, companyId, id, ...allowed);
  return { orderId: receipt.orderId, number };
}

export async function updateReceipt(
  auth: AuthContext,
  id: string,
  input: ReceiptInput,
  meta: RequestMeta,
) {
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    const { orderId, number } = await lockBoth(tx, companyId, id, "DRAFT");
    const { orderLines } = await checkLines(tx, companyId, orderId, input.lines);
    await tx.goodsReceipt.update({
      where: { companyId_id: { companyId, id } },
      data: toHeader(input),
    });
    await tx.goodsReceiptLine.deleteMany({ where: { companyId, receiptId: id } });
    await tx.goodsReceiptLine.createMany({ data: toLines(companyId, id, input, orderLines) });
    await auditChange(tx, auth, meta, {
      action: `${kind}.update`,
      targetType: kind,
      targetId: id,
      after: { name: number, date: input.date },
    });
  });
}

export async function cancelReceipt(auth: AuthContext, id: string, meta: RequestMeta) {
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    const { number } = await lockBoth(tx, companyId, id, "DRAFT");
    await tx.goodsReceipt.update({
      where: { companyId_id: { companyId, id } },
      data: { status: "CANCELLED" },
    });
    await auditChange(tx, auth, meta, {
      action: `${kind}.cancel`,
      targetType: kind,
      targetId: id,
      after: { name: number },
    });
  });
}

/**
 * Brings the accepted goods into stock: debit stock, credit "received, not invoiced".
 * The cost is that of the order, landed cost included. The bill later only clears that account.
 */
export async function postReceipt(auth: AuthContext, id: string, meta: RequestMeta) {
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    const { orderId, number } = await lockBoth(tx, companyId, id, "DRAFT");
    const receipt = await tx.goodsReceipt.findUniqueOrThrow({
      where: { companyId_id: { companyId, id } },
      select: {
        date: true,
        lines: { select: { id: true, orderLineId: true, itemId: true, accepted: true, damaged: true, rejected: true } },
        order: { select: { status: true, landedCost: true } },
      },
    });
    if (!["APPROVED", "PARTLY_RECEIVED"].includes(receipt.order.status)) {
      throw new AppError(409, "WRONG_STATUS", "The order is not open", { status: receipt.order.status });
    }
    const date = fromDate(receipt.date);
    const { orderLines, received } = await checkLines(
      tx,
      companyId,
      orderId,
      receipt.lines.map((line) => ({
        orderLineId: line.orderLineId,
        accepted: line.accepted.toString(),
        damaged: "0",
        rejected: "0",
      })),
    );
    const costs = stockCosts(orderLines, receipt.order.landedCost);

    const accepted = receipt.lines
      .filter((line) => !line.accepted.isZero())
      .map((line) => {
        const index = orderLines.findIndex((item) => item.id === line.orderLineId);
        const orderLine = orderLines[index]!;
        const before = received.get(orderLine.id) ?? 0;
        return {
          ...line,
          stockQuantity: new Decimal(line.accepted).times(orderLine.factor).toDecimalPlaces(4),
          value: shareOf(costs[index]!, orderLine.quantity, line.accepted, before),
        };
      });

    if (accepted.length > 0) {
      const source = { date, sourceType: kind, sourceId: id, sourceNumber: number };
      await moveStock(
        tx,
        auth,
        source,
        accepted.map((line) => ({
          itemId: line.itemId,
          kind: "receipt",
          direction: "in",
          quantity: line.stockQuantity,
          value: line.value,
        })),
      );
      for (const { id: lineId, value } of accepted) {
        await tx.goodsReceiptLine.update({
          where: { companyId_id: { companyId, id: lineId } },
          data: { value: moneyText(value) },
        });
      }
      const total = sum(accepted.map((line) => line.value));
      if (!total.isZero()) {
        await postJournal(tx, auth, {
          ...source,
          event: "post",
          lines: [
            ...(await stockLines(tx, companyId, accepted)).map(({ account, value }) => ({
              account,
              debit: value,
            })),
            { account: "receivedNotInvoiced", credit: total },
          ],
        });
      }
    }
    await tx.goodsReceipt.update({
      where: { companyId_id: { companyId, id } },
      data: { status: "POSTED" },
    });
    await refreshStatus(tx, companyId, orderId);
    await auditChange(tx, auth, meta, {
      action: `${kind}.post`,
      targetType: kind,
      targetId: id,
      after: { name: number, date },
    });
  });
}

/** Adds up values per stock account: raw materials, packaging and so on. */
export async function stockLines(
  db: Db,
  companyId: string,
  lines: { itemId: string; value: Decimal }[],
) {
  const types = await loadTypes(
    db,
    companyId,
    lines.map((line) => line.itemId),
  );
  const totals = new Map<AccountKey, Decimal>();
  for (const { itemId, value } of lines) {
    const account = stockAccounts[types.get(itemId)!];
    totals.set(account, (totals.get(account) ?? new Decimal(0)).plus(value));
  }
  return [...totals].map(([account, value]) => ({ account, value }));
}

/** Only while nothing is built on it: no bill, no return, and the goods are still there. */
export async function reverseReceipt(
  auth: AuthContext,
  id: string,
  reason: string,
  meta: RequestMeta,
) {
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    const { orderId, number } = await lockBoth(tx, companyId, id, "POSTED");
    const { billId } = await tx.goodsReceipt.findUniqueOrThrow({
      where: { companyId_id: { companyId, id } },
      select: { billId: true },
    });
    if (billId) throw new AppError(409, "HAS_BILL", "A bill covers this receipt");
    const returns = await tx.purchaseReturn.count({
      where: { companyId, receiptId: id, status: { in: ["DRAFT", "POSTED"] } },
    });
    if (returns > 0) throw new AppError(409, "DEPENDS_ON_LATER", "Goods of this receipt were returned");

    const source = { sourceType: kind, sourceId: id };
    await reverseStock(tx, auth, { ...source, date: today(), sourceNumber: number });
    await reverseSource(tx, auth, source, { date: today(), reason });
    await tx.goodsReceipt.update({
      where: { companyId_id: { companyId, id } },
      data: { status: "REVERSED" },
    });
    const { status } = await tx.purchaseOrder.findUniqueOrThrow({
      where: { companyId_id: { companyId, id: orderId } },
      select: { status: true },
    });
    // A closed order stays closed.
    if (status !== "CLOSED") await refreshStatus(tx, companyId, orderId);
    await auditChange(tx, auth, meta, {
      action: `${kind}.reverse`,
      targetType: kind,
      targetId: id,
      before: { name: number },
      reason,
    });
  });
}

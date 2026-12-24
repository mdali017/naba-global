import type { Prisma } from "../../generated/prisma/client.js";
import { fromDate, toDate, today } from "../../lib/dates.js";
import { AppError } from "../../lib/errors.js";
import { Decimal, moneyText, quantityText, roundMoney, shareOf, sum } from "../../lib/money.js";
import { pageMeta, toSkipTake } from "../../lib/pagination.js";
import { type Db, prisma } from "../../lib/prisma.js";
import { auditChange, type RequestMeta } from "../../services/audit.service.js";
import { createOnce, documentNotFound, lockDocument } from "../../services/document.service.js";
import { itemError } from "../../services/item-error.js";
import { postJournal, reverseSource } from "../../services/ledger.service.js";
import { moveStock, reverseStock } from "../../services/stock.service.js";
import type { AuthContext } from "../auth/auth.repository.js";
import {
  returnedQuantities,
  returnedValues,
  stockLines,
} from "../goods-receipts/goods-receipts.service.js";
import { lockSupplier } from "../suppliers/suppliers.repository.js";
import type { ListReturnsQuery, NewReturnInput, ReturnInput } from "./purchase-returns.schema.js";

const kind = "purchaseReturn";
const seesCost = (auth: AuthContext) => auth.permissions.includes("cost.view");

const listFields = {
  id: true,
  number: true,
  date: true,
  reason: true,
  status: true,
  netAmount: true,
  taxAmount: true,
  receipt: {
    select: {
      id: true,
      number: true,
      order: { select: { supplier: { select: { id: true, name: true } } } },
    },
  },
} satisfies Prisma.PurchaseReturnSelect;

type Row = Prisma.PurchaseReturnGetPayload<{ select: typeof listFields }>;
const present = (auth: AuthContext, { date, netAmount, taxAmount, receipt, ...row }: Row) => ({
  ...row,
  date: fromDate(date),
  receipt: { id: receipt.id, number: receipt.number },
  supplier: receipt.order.supplier,
  ...(seesCost(auth) && { total: moneyText(new Decimal(netAmount).plus(taxAmount)) }),
});

export async function listReturns(auth: AuthContext, query: ListReturnsQuery) {
  const { search, status, sort, order } = query;
  const contains = { contains: search, mode: "insensitive" } as const;
  const where: Prisma.PurchaseReturnWhereInput = {
    companyId: auth.companyId,
    status,
    OR: search
      ? [
          { number: contains },
          { receipt: { number: contains } },
          { receipt: { order: { supplier: { name: contains } } } },
        ]
      : undefined,
  };
  const [rows, total] = await Promise.all([
    prisma.purchaseReturn.findMany({
      where,
      select: listFields,
      orderBy: [{ [sort]: order }, { number: order }],
      ...toSkipTake(query),
    }),
    prisma.purchaseReturn.count({ where }),
  ]);
  return { data: rows.map((row) => present(auth, row)), meta: pageMeta(query, total) };
}

export async function getReturn(auth: AuthContext, id: string) {
  const row = await prisma.purchaseReturn.findFirst({
    where: { companyId: auth.companyId, id },
    select: {
      ...listFields,
      lines: {
        select: {
          id: true,
          receiptLineId: true,
          quantity: true,
          item: { select: { id: true, sku: true, name: true } },
          receiptLine: {
            select: { accepted: true, orderLine: { select: { unit: { select: { name: true } } } } },
          },
        },
      },
    },
  });
  if (!row) throw documentNotFound();
  const { lines, ...rest } = row;
  return {
    ...present(auth, rest),
    lines: lines.map(({ receiptLine, quantity, ...line }) => ({
      ...line,
      quantity: quantityText(quantity),
      accepted: quantityText(receiptLine.accepted),
      unit: receiptLine.orderLine.unit,
    })),
  };
}

/** Never more than was accepted, counting what went back before. */
async function checkLines(db: Db, companyId: string, receiptId: string, input: ReturnInput["lines"]) {
  const receiptLines = await db.goodsReceiptLine.findMany({
    where: { companyId, receiptId },
    select: {
      id: true,
      itemId: true,
      accepted: true,
      value: true,
      orderLine: { select: { factor: true } },
    },
  });
  const returned = await returnedQuantities(db, companyId, receiptId);
  const checked = [];
  for (const { receiptLineId, quantity } of input) {
    const line = receiptLines.find((entry) => entry.id === receiptLineId);
    if (!line) throw new AppError(422, "VALIDATION_FAILED", "Not a line of this receipt");
    const before = returned.get(line.id) ?? new Decimal(0);
    if (before.plus(quantity).gt(line.accepted)) {
      const remaining = quantityText(new Decimal(line.accepted).minus(before));
      throw await itemError(db, companyId, line.itemId, "EXCEEDS_RECEIVED", "More than was received", {
        remaining,
      });
    }
    checked.push({ ...line, quantity: new Decimal(quantity), before });
  }
  return checked;
}

const toLines = (
  companyId: string,
  returnId: string,
  lines: Awaited<ReturnType<typeof checkLines>>,
) =>
  lines.map((line) => ({
    companyId,
    returnId,
    receiptLineId: line.id,
    itemId: line.itemId,
    quantity: quantityText(line.quantity),
  }));

export function createReturn(
  auth: AuthContext,
  { id, receiptId, ...input }: NewReturnInput,
  meta: RequestMeta,
) {
  const { companyId, userId } = auth;
  return createOnce(kind, auth, meta, id, async (tx, number) => {
    const receipt = await lockDocument(tx, "goodsReceipt", companyId, receiptId, "POSTED");
    const lines = await checkLines(tx, companyId, receiptId, input.lines);
    await tx.purchaseReturn.create({
      data: {
        id,
        companyId,
        receiptId,
        number,
        date: toDate(input.date),
        reason: input.reason,
        createdBy: userId,
      },
    });
    await tx.purchaseReturnLine.createMany({ data: toLines(companyId, id, lines) });
    return { receipt: receipt.number, date: input.date, reason: input.reason };
  });
}

/** Always in this order: the supplier, the receipt, the return. */
async function lockBoth(db: Db, companyId: string, id: string, ...allowed: string[]) {
  const row = await db.purchaseReturn.findFirst({
    where: { companyId, id },
    select: { receiptId: true, receipt: { select: { order: { select: { supplierId: true } } } } },
  });
  if (!row) throw documentNotFound();
  await lockSupplier(db, companyId, row.receipt.order.supplierId);
  await lockDocument(db, "goodsReceipt", companyId, row.receiptId, "POSTED");
  const { number } = await lockDocument(db, kind, companyId, id, ...allowed);
  return { ...row, number };
}

export async function updateReturn(
  auth: AuthContext,
  id: string,
  input: ReturnInput,
  meta: RequestMeta,
) {
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    const { receiptId, number } = await lockBoth(tx, companyId, id, "DRAFT");
    const lines = await checkLines(tx, companyId, receiptId, input.lines);
    await tx.purchaseReturn.update({
      where: { companyId_id: { companyId, id } },
      data: { date: toDate(input.date), reason: input.reason },
    });
    await tx.purchaseReturnLine.deleteMany({ where: { companyId, returnId: id } });
    await tx.purchaseReturnLine.createMany({ data: toLines(companyId, id, lines) });
    await auditChange(tx, auth, meta, {
      action: `${kind}.update`,
      targetType: kind,
      targetId: id,
      after: { name: number, date: input.date, reason: input.reason },
    });
  });
}

export async function cancelReturn(auth: AuthContext, id: string, meta: RequestMeta) {
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    const { number } = await lockBoth(tx, companyId, id, "DRAFT");
    await tx.purchaseReturn.update({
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
 * Takes the goods out at what they cost when they came in. Before the bill this lowers "received,
 * not invoiced". After it, the supplier owes us what the bill charged for them, VAT included.
 */
export async function postReturn(auth: AuthContext, id: string, meta: RequestMeta) {
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    const { receiptId, number } = await lockBoth(tx, companyId, id, "DRAFT");
    const { date, lines, receipt } = await tx.purchaseReturn.findUniqueOrThrow({
      where: { companyId_id: { companyId, id } },
      select: {
        date: true,
        lines: { select: { receiptLineId: true, quantity: true } },
        receipt: {
          select: {
            order: { select: { supplierId: true } },
            bill: {
              select: {
                id: true,
                status: true,
                netAmount: true,
                taxAmount: true,
                receipts: { select: { id: true, lines: { select: { value: true } } } },
              },
            },
          },
        },
      },
    });
    const { supplierId } = receipt.order;
    const bill = receipt.bill?.status === "POSTED" ? receipt.bill : null;

    const checked = await checkLines(
      tx,
      companyId,
      receiptId,
      lines.map((line) => ({
        receiptLineId: line.receiptLineId,
        quantity: line.quantity.toString(),
      })),
    );
    const goods = checked.map((line) => ({
      itemId: line.itemId,
      stockQuantity: line.quantity.times(line.orderLine.factor).toDecimalPlaces(4),
      cost: shareOf(line.value, line.accepted, line.quantity, line.before),
    }));
    const cost = sum(goods.map((line) => line.cost));

    let net = cost;
    let tax = new Decimal(0);
    if (bill) {
      const values = bill.receipts.flatMap((entry) => entry.lines.map((line) => line.value));
      const before = await returnedValues(
        tx,
        companyId,
        bill.receipts.map((entry) => entry.id),
      );
      const billed = sum(values).minus(sum([...before.values()]));
      if (!billed.isZero()) {
        net = roundMoney(cost.times(bill.netAmount).dividedBy(billed));
        tax = roundMoney(cost.times(bill.taxAmount).dividedBy(billed));
      }
    }

    const source = {
      date: fromDate(date),
      sourceType: kind,
      sourceId: id,
      sourceNumber: number,
    };
    const taken = await moveStock(
      tx,
      auth,
      source,
      goods.map((line) => ({
        itemId: line.itemId,
        kind: "purchase_return",
        direction: "out",
        quantity: line.stockQuantity,
        originalValue: line.cost,
      })),
    );
    const stock = await stockLines(
      tx,
      companyId,
      goods.map((line, index) => ({ itemId: line.itemId, value: taken[index]! })),
    );
    const difference = net.minus(sum(taken));
    if (!net.isZero() || !sum(taken).isZero()) {
      await postJournal(tx, auth, {
        ...source,
        event: "post",
        lines: [
          bill
            ? { account: "payables", debit: net.plus(tax), supplierId }
            : { account: "receivedNotInvoiced", debit: net },
          { account: "inputTax", credit: tax },
          ...stock.map(({ account, value }) => ({ account, credit: value })),
          difference.isNegative()
            ? { account: "purchaseDifferences", debit: difference.abs() }
            : { account: "purchaseDifferences", credit: difference },
        ],
      });
    }
    await tx.purchaseReturn.update({
      where: { companyId_id: { companyId, id } },
      data: {
        status: "POSTED",
        billId: bill?.id ?? null,
        netAmount: moneyText(net),
        taxAmount: moneyText(tax),
      },
    });
    await auditChange(tx, auth, meta, {
      action: `${kind}.post`,
      targetType: kind,
      targetId: id,
      after: { name: number, total: moneyText(net.plus(tax)) },
    });
  });
}

export async function reverseReturn(
  auth: AuthContext,
  id: string,
  reason: string,
  meta: RequestMeta,
) {
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    const { receiptId, number } = await lockBoth(tx, companyId, id, "POSTED");
    const { billId } = await tx.purchaseReturn.findUniqueOrThrow({
      where: { companyId_id: { companyId, id } },
      select: { billId: true },
    });
    const receipt = await tx.goodsReceipt.findUniqueOrThrow({
      where: { companyId_id: { companyId, id: receiptId } },
      select: { bill: { select: { id: true, status: true } } },
    });
    // The bill was made without these goods.
    if (!billId && receipt.bill?.status === "POSTED") {
      throw new AppError(409, "HAS_BILL", "A bill was posted after this return");
    }
    const source = { sourceType: kind, sourceId: id };
    await reverseStock(tx, auth, { ...source, date: today(), sourceNumber: number });
    await reverseSource(tx, auth, source, { date: today(), reason });
    await tx.purchaseReturn.update({
      where: { companyId_id: { companyId, id } },
      data: { status: "REVERSED" },
    });
    await auditChange(tx, auth, meta, {
      action: `${kind}.reverse`,
      targetType: kind,
      targetId: id,
      before: { name: number },
      reason,
    });
  });
}

import type { Prisma } from "../../generated/prisma/client.js";
import { fromDate, toDate } from "../../lib/dates.js";
import { AppError } from "../../lib/errors.js";
import { costText, Decimal, moneyText, quantityText, sum } from "../../lib/money.js";
import { pageMeta, toSkipTake } from "../../lib/pagination.js";
import { type Db, prisma } from "../../lib/prisma.js";
import { auditChange, type RequestMeta } from "../../services/audit.service.js";
import { createOnce, documentNotFound, lockDocument } from "../../services/document.service.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { loadItems } from "../products/item-units.js";
import { netOf, orderTotals, taxOf } from "./purchase-orders.math.js";
import type { ListOrdersQuery, NewOrderInput, OrderInput } from "./purchase-orders.schema.js";

const seesCost = (auth: AuthContext) => auth.permissions.includes("cost.view");

const listFields = {
  id: true,
  number: true,
  date: true,
  expectedDate: true,
  status: true,
  landedCost: true,
  supplier: { select: { id: true, code: true, name: true } },
  lines: { select: { quantity: true, unitCost: true, discount: true, taxRate: true } },
} satisfies Prisma.PurchaseOrderSelect;

export async function listOrders(
  auth: AuthContext,
  query: ListOrdersQuery,
  page: { skip: number; take: number } = toSkipTake(query),
) {
  const { search, status, open, supplierId, from, to, sort, order } = query;
  const contains = { contains: search, mode: "insensitive" } as const;
  const where: Prisma.PurchaseOrderWhereInput = {
    companyId: auth.companyId,
    status: open ? { in: ["APPROVED", "PARTLY_RECEIVED"] } : status,
    supplierId,
    date: { gte: from && toDate(from), lte: to && toDate(to) },
    OR: search ? [{ number: contains }, { supplier: { name: contains } }] : undefined,
  };
  const [rows, total] = await Promise.all([
    prisma.purchaseOrder.findMany({
      where,
      select: listFields,
      orderBy: [{ [sort]: order }, { number: order }],
      ...page,
    }),
    prisma.purchaseOrder.count({ where }),
  ]);
  const data = rows.map(({ lines, landedCost, date, expectedDate, ...row }) => ({
    ...row,
    date: fromDate(date),
    expectedDate: expectedDate && fromDate(expectedDate),
    ...(seesCost(auth) && { total: moneyText(orderTotals(lines, landedCost).total) }),
  }));
  return { data, meta: pageMeta(query, total) };
}

/** Accepted so far per order line, reversed receipts left out. */
export async function receivedQuantities(db: Db, companyId: string, orderId: string) {
  const rows = await db.goodsReceiptLine.groupBy({
    by: ["orderLineId"],
    where: { companyId, receipt: { orderId, status: "POSTED" } },
    _sum: { accepted: true },
  });
  return new Map(rows.map((row) => [row.orderLineId, new Decimal(row._sum.accepted ?? 0)]));
}

export async function getOrder(auth: AuthContext, id: string) {
  const { companyId } = auth;
  const row = await prisma.purchaseOrder.findFirst({
    where: { companyId, id },
    select: {
      ...listFields,
      note: true,
      lines: {
        select: {
          id: true,
          quantity: true,
          unitCost: true,
          discount: true,
          taxRate: true,
          factor: true,
          unit: { select: { id: true, name: true } },
          item: { select: { id: true, sku: true, name: true, type: true } },
        },
        orderBy: { position: "asc" },
      },
      receipts: {
        select: { id: true, number: true, date: true, status: true },
        orderBy: { number: "asc" },
      },
    },
  });
  if (!row) throw documentNotFound();
  const received = await receivedQuantities(prisma, companyId, id);
  const { lines, landedCost, receipts, date, expectedDate, ...order } = row;
  const totals = orderTotals(lines, landedCost);
  const withCost = seesCost(auth);

  return {
    ...order,
    date: fromDate(date),
    expectedDate: expectedDate && fromDate(expectedDate),
    receipts: receipts.map((receipt) => ({ ...receipt, date: fromDate(receipt.date) })),
    ...(withCost && {
      landedCost: moneyText(landedCost),
      netAmount: moneyText(totals.net),
      taxAmount: moneyText(totals.tax),
      total: moneyText(totals.total),
    }),
    lines: lines.map((line) => {
      const { quantity, unitCost, discount, taxRate, factor, ...rest } = line;
      const done = received.get(line.id) ?? new Decimal(0);
      return {
        ...rest,
        factor: costText(factor),
        quantity: quantityText(quantity),
        received: quantityText(done),
        remaining: quantityText(Decimal.max(new Decimal(quantity).minus(done), 0)),
        ...(withCost && {
          unitCost: costText(unitCost),
          discount: moneyText(discount),
          taxRate: moneyText(taxRate),
          netAmount: moneyText(netOf(line)),
          taxAmount: moneyText(taxOf(line)),
        }),
      };
    }),
  };
}

async function check(db: Db, companyId: string, input: OrderInput) {
  const supplier = await db.supplier.findFirst({
    where: { companyId, id: input.supplierId, isActive: true },
    select: { name: true },
  });
  if (!supplier) throw new AppError(422, "VALIDATION_FAILED", "Unknown or inactive supplier");
  if (input.lines.some((line) => netOf(line).isNegative())) {
    throw new AppError(422, "VALIDATION_FAILED", "A discount is larger than the line");
  }
  const { items, factors } = await loadItems(db, companyId, input.lines);
  return { supplier: supplier.name, items, factors };
}

const toLines = (companyId: string, orderId: string, input: OrderInput, factors: Decimal[]) =>
  input.lines.map((line, position) => ({
    ...line,
    companyId,
    orderId,
    position,
    factor: costText(factors[position]!),
  }));

const toHeader = ({ supplierId, date, expectedDate, landedCost, note }: OrderInput) => ({
  supplierId,
  date: toDate(date),
  expectedDate: expectedDate && toDate(expectedDate),
  landedCost,
  note,
});

const summary = (supplier: string, input: OrderInput) => ({
  supplier,
  date: input.date,
  total: moneyText(orderTotals(input.lines, input.landedCost).total),
  lines: input.lines.length,
});

/** Someone who may not see costs would be saving zeros without knowing. */
function assertSeesCost(auth: AuthContext) {
  if (!seesCost(auth)) throw new AppError(403, "FORBIDDEN", "Needs permission cost.view");
}

export function createOrder(auth: AuthContext, { id, ...input }: NewOrderInput, meta: RequestMeta) {
  assertSeesCost(auth);
  const { companyId, userId } = auth;
  return createOnce("purchaseOrder", auth, meta, id, async (tx, number) => {
    const { supplier, factors } = await check(tx, companyId, input);
    await tx.purchaseOrder.create({
      data: { id, companyId, number, createdBy: userId, ...toHeader(input) },
    });
    await tx.purchaseOrderLine.createMany({ data: toLines(companyId, id, input, factors) });
    return summary(supplier, input);
  });
}

export async function updateOrder(
  auth: AuthContext,
  id: string,
  input: OrderInput,
  meta: RequestMeta,
) {
  assertSeesCost(auth);
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    const { number } = await lockDocument(tx, "purchaseOrder", companyId, id, "DRAFT");
    const { supplier, factors } = await check(tx, companyId, input);
    await tx.purchaseOrder.update({
      where: { companyId_id: { companyId, id } },
      data: toHeader(input),
    });
    await tx.purchaseOrderLine.deleteMany({ where: { companyId, orderId: id } });
    await tx.purchaseOrderLine.createMany({ data: toLines(companyId, id, input, factors) });
    await auditChange(tx, auth, meta, {
      action: "purchaseOrder.update",
      targetType: "purchaseOrder",
      targetId: id,
      after: { name: number, ...summary(supplier, input) },
    });
  });
}

type Step = "submit" | "approve" | "send_back" | "cancel" | "close";
const steps: Record<Step, { from: string[]; to: "PENDING" | "APPROVED" | "DRAFT" | "CANCELLED" | "CLOSED" }> = {
  submit: { from: ["DRAFT"], to: "PENDING" },
  approve: { from: ["PENDING"], to: "APPROVED" },
  send_back: { from: ["PENDING"], to: "DRAFT" },
  // Once something came in, only the rest can be called off.
  cancel: { from: ["DRAFT", "PENDING", "APPROVED"], to: "CANCELLED" },
  close: { from: ["PARTLY_RECEIVED"], to: "CLOSED" },
};

export async function moveOrder(
  auth: AuthContext,
  id: string,
  step: Step,
  reason: string | undefined,
  meta: RequestMeta,
) {
  const { companyId, userId } = auth;
  const { from, to } = steps[step];
  await prisma.$transaction(async (tx) => {
    const { number, status } = await lockDocument(tx, "purchaseOrder", companyId, id, ...from);
    if (step === "cancel" || step === "close") {
      const waiting = await tx.goodsReceipt.count({
        where: { companyId, orderId: id, status: "DRAFT" },
      });
      if (waiting > 0) throw new AppError(409, "IN_USE", "A receipt for this order is not finished");
    }
    await tx.purchaseOrder.update({
      where: { companyId_id: { companyId, id } },
      data: { status: to, ...(step === "approve" && { approvedBy: userId }) },
    });
    await auditChange(tx, auth, meta, {
      action: `purchaseOrder.${step}`,
      targetType: "purchaseOrder",
      targetId: id,
      before: { name: number, status },
      after: { name: number, status: to },
      reason,
    });
  });
}

/** Sets the status that follows from what has come in. The caller holds the lock on the order. */
export async function refreshStatus(db: Db, companyId: string, id: string) {
  const lines = await db.purchaseOrderLine.findMany({
    where: { companyId, orderId: id },
    select: { id: true, quantity: true },
  });
  const received = await receivedQuantities(db, companyId, id);
  const done = lines.every((line) => received.get(line.id)?.gte(line.quantity));
  const any = sum([...received.values()]).gt(0);
  await db.purchaseOrder.update({
    where: { companyId_id: { companyId, id } },
    data: { status: done ? "RECEIVED" : any ? "PARTLY_RECEIVED" : "APPROVED" },
  });
}

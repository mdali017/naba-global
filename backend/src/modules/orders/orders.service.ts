import type { Prisma } from "../../generated/prisma/client.js";
import { fromDate, toDate } from "../../lib/dates.js";
import { AppError } from "../../lib/errors.js";
import { costText, Decimal, moneyText, quantityText, sum } from "../../lib/money.js";
import { pageMeta, toSkipTake } from "../../lib/pagination.js";
import { type Db, prisma } from "../../lib/prisma.js";
import { auditChange, type RequestMeta } from "../../services/audit.service.js";
import { createOnce, documentNotFound, lockDocument } from "../../services/document.service.js";
import { itemStock, reserveStock } from "../../services/stock.service.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { dealerScope, lockDealer } from "../dealers/dealers.repository.js";
import { checkCredit } from "./credit.service.js";
import { priceInput } from "./order-pricing.js";
import type { ApproveInput, ListOrdersQuery, NewOrderInput, OrderInput } from "./orders.schema.js";

const kind = "order";

const listFields = {
  id: true,
  number: true,
  date: true,
  deliveryDate: true,
  status: true,
  total: true,
  dealer: { select: { id: true, code: true, name: true } },
  salesExecutive: { select: { user: { select: { id: true, name: true } } } },
} satisfies Prisma.SalesOrderSelect;

export async function listOrders(
  auth: AuthContext,
  query: ListOrdersQuery,
  page: { skip: number; take: number } = toSkipTake(query),
) {
  const { search, status, open, dealerId, from, to, sort, order } = query;
  const contains = { contains: search, mode: "insensitive" } as const;
  const where: Prisma.SalesOrderWhereInput = {
    companyId: auth.companyId,
    dealer: dealerScope(auth),
    status: open ? { in: ["APPROVED", "PARTLY_DELIVERED"] } : status,
    dealerId,
    date: { gte: from && toDate(from), lte: to && toDate(to) },
    OR: search ? [{ number: contains }, { dealer: { name: contains } }] : undefined,
  };
  const [rows, total] = await Promise.all([
    prisma.salesOrder.findMany({
      where,
      select: listFields,
      orderBy: [{ [sort]: order }, { number: order }],
      ...page,
    }),
    prisma.salesOrder.count({ where }),
  ]);
  const data = rows.map(({ date, deliveryDate, total: value, salesExecutive, ...row }) => ({
    ...row,
    date: fromDate(date),
    deliveryDate: deliveryDate && fromDate(deliveryDate),
    salesExecutive: salesExecutive?.user ?? null,
    total: moneyText(value),
  }));
  return { data, meta: pageMeta(query, total) };
}

/** Delivered so far per order line. */
export async function deliveredQuantities(db: Db, companyId: string, orderId: string) {
  const rows = await db.deliveryLine.groupBy({
    by: ["orderLineId"],
    where: { companyId, delivery: { orderId, status: "POSTED" } },
    _sum: { quantity: true },
  });
  const delivered = new Map(
    rows.map((row) => [row.orderLineId, new Decimal(row._sum.quantity ?? 0)]),
  );
  return (lineId: string) => delivered.get(lineId) ?? new Decimal(0);
}

/**
 * Stock units of a part of a line. `before` was already delivered, so all parts together take
 * exactly what was reserved, however they are rounded.
 */
export function stockQuantity(
  factor: Prisma.Decimal,
  part: Prisma.Decimal,
  before: Prisma.Decimal = new Decimal(0),
) {
  const units = (quantity: Prisma.Decimal) =>
    new Decimal(quantity).times(factor).toDecimalPlaces(4);
  return units(before.plus(part)).minus(units(before));
}

export async function getOrder(auth: AuthContext, id: string) {
  const { companyId } = auth;
  const row = await prisma.salesOrder.findFirst({
    where: { companyId, id, dealer: dealerScope(auth) },
    select: {
      ...listFields,
      deliveryAddress: true,
      paymentDays: true,
      note: true,
      pricesIncludeVat: true,
      orderDiscount: true,
      transportCharge: true,
      overDiscounted: true,
      grossAmount: true,
      discountAmount: true,
      netAmount: true,
      taxAmount: true,
      overrideReason: true,
      lines: {
        select: {
          id: true,
          quantity: true,
          factor: true,
          listPrice: true,
          unitPrice: true,
          manualDiscount: true,
          grossAmount: true,
          discountAmount: true,
          netAmount: true,
          taxCode: true,
          taxRate: true,
          taxAmount: true,
          unit: { select: { id: true, name: true } },
          item: { select: { id: true, sku: true, name: true, type: true } },
        },
        orderBy: { position: "asc" },
      },
      deliveries: {
        select: { id: true, number: true, date: true, status: true },
        orderBy: { number: "asc" },
      },
      invoices: {
        select: { id: true, number: true, date: true, total: true },
        orderBy: { number: "asc" },
      },
    },
  });
  if (!row) throw documentNotFound();
  const { lines, deliveries, invoices, salesExecutive, date, deliveryDate, ...order } = row;
  const delivered = await deliveredQuantities(prisma, companyId, id);
  const isOpen = order.status === "APPROVED" || order.status === "PARTLY_DELIVERED";
  const isWaiting = order.status === "DRAFT" || order.status === "PENDING";
  const mayDo = (permission: "dealers.view" | "invoices.view") =>
    auth.permissions.includes(permission);

  return {
    ...order,
    date: fromDate(date),
    deliveryDate: deliveryDate && fromDate(deliveryDate),
    salesExecutive: salesExecutive?.user ?? null,
    orderDiscount: moneyText(order.orderDiscount),
    transportCharge: moneyText(order.transportCharge),
    grossAmount: moneyText(order.grossAmount),
    discountAmount: moneyText(order.discountAmount),
    netAmount: moneyText(order.netAmount),
    taxAmount: moneyText(order.taxAmount),
    total: moneyText(order.total),
    // Decides whether it can be approved, so it is only of interest until then.
    credit:
      isWaiting && mayDo("dealers.view")
        ? await checkCredit(prisma, companyId, order.dealer.id, order)
        : null,
    deliveries: deliveries.map((entry) => ({ ...entry, date: fromDate(entry.date) })),
    invoices: mayDo("invoices.view")
      ? invoices.map((entry) => ({
          ...entry,
          date: fromDate(entry.date),
          total: moneyText(entry.total),
        }))
      : [],
    lines: lines.map((line) => {
      const done = delivered(line.id);
      const remaining = Decimal.max(new Decimal(line.quantity).minus(done), 0);
      return {
        ...line,
        factor: costText(line.factor),
        quantity: quantityText(line.quantity),
        delivered: quantityText(done),
        remaining: quantityText(remaining),
        reserved: quantityText(isOpen ? remaining : 0),
        listPrice: moneyText(line.listPrice),
        unitPrice: moneyText(line.unitPrice),
        manualDiscount: moneyText(line.manualDiscount),
        grossAmount: moneyText(line.grossAmount),
        discountAmount: moneyText(line.discountAmount),
        netAmount: moneyText(line.netAmount),
        taxRate: moneyText(line.taxRate),
        taxAmount: moneyText(line.taxAmount),
      };
    }),
  };
}

/** What an order would cost and whether the dealer may have it, before anything is saved. */
export async function quoteOrder(auth: AuthContext, input: OrderInput) {
  const { dealer, settings, priced, lines, totals } = await priceInput(prisma, auth, input);
  const paymentDays = input.paymentDays ?? termsOf(dealer);
  const stock = auth.permissions.includes("inventory.view")
    ? await itemStock(
        prisma,
        auth.companyId,
        lines.map((line) => line.itemId),
      )
    : null;
  return {
    ...totals,
    paymentDays,
    discountEnabled: settings.discountEnabled,
    vatEnabled: settings.vatEnabled,
    rules: priced.rules,
    lines: lines.map((line, index) => ({
      ...line,
      rules: priced.lines[index]!.rules,
      /** What is not reserved for others, in the unit of the line. */
      available:
        stock &&
        quantityText(
          (stock.get(line.itemId)?.available ?? new Decimal(0))
            .dividedBy(line.factor)
            .toDecimalPlaces(4, Decimal.ROUND_DOWN),
        ),
    })),
    credit: await checkCredit(prisma, auth.companyId, dealer.id, {
      total: totals.total,
      paymentDays,
    }),
  };
}

type PricedDealer = Awaited<ReturnType<typeof priceInput>>["dealer"];
const termsOf = (dealer: PricedDealer) =>
  dealer.creditMode === "CASH_ONLY" ? 0 : dealer.creditDays;

async function toRow(db: Db, auth: AuthContext, input: OrderInput) {
  const { companyId, userId, assignedOnly } = auth;
  const { dealer, lines, totals } = await priceInput(db, auth, input);
  const salesExecutiveId = assignedOnly
    ? userId
    : (input.salesExecutiveId ?? dealer.salesExecutiveId);
  if (salesExecutiveId) {
    const found = await db.membership.count({ where: { companyId, userId: salesExecutiveId } });
    if (found === 0) throw new AppError(422, "VALIDATION_FAILED", "Not a user of this company");
  }
  return {
    header: {
      dealerId: dealer.id,
      salesExecutiveId,
      date: toDate(input.date),
      deliveryDate: input.deliveryDate && toDate(input.deliveryDate),
      deliveryAddress: input.deliveryAddress ?? dealer.deliveryAddress ?? dealer.billingAddress,
      paymentDays: input.paymentDays ?? termsOf(dealer),
      note: input.note,
      ...totals,
    },
    lines,
    summary: {
      dealer: dealer.name,
      date: input.date,
      total: totals.total,
      discount: totals.discountAmount,
      lines: lines.length,
    },
  };
}

export function createOrder(auth: AuthContext, { id, ...input }: NewOrderInput, meta: RequestMeta) {
  const { companyId, userId } = auth;
  return createOnce(kind, auth, meta, id, async (tx, number) => {
    const { header, lines, summary } = await toRow(tx, auth, input);
    await tx.salesOrder.create({ data: { id, companyId, number, createdBy: userId, ...header } });
    await tx.salesOrderLine.createMany({
      data: lines.map((line) => ({ ...line, companyId, orderId: id })),
    });
    return summary;
  });
}

/** Finds an order that this person may see, and locks its dealer and then the order itself. */
async function lockOrder(db: Db, auth: AuthContext, id: string, ...allowed: string[]) {
  const { companyId } = auth;
  const order = await db.salesOrder.findFirst({
    where: { companyId, id, dealer: dealerScope(auth) },
    select: { dealerId: true },
  });
  if (!order) throw documentNotFound();
  await lockDealer(db, companyId, order.dealerId);
  return { ...order, ...(await lockDocument(db, kind, companyId, id, ...allowed)) };
}

export async function updateOrder(
  auth: AuthContext,
  id: string,
  input: OrderInput,
  meta: RequestMeta,
) {
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    const { number } = await lockOrder(tx, auth, id, "DRAFT");
    const { header, lines, summary } = await toRow(tx, auth, input);
    await tx.salesOrder.update({ where: { companyId_id: { companyId, id } }, data: header });
    await tx.salesOrderLine.deleteMany({ where: { companyId, orderId: id } });
    await tx.salesOrderLine.createMany({
      data: lines.map((line) => ({ ...line, companyId, orderId: id })),
    });
    await auditChange(tx, auth, meta, {
      action: `${kind}.update`,
      targetType: kind,
      targetId: id,
      after: { name: number, ...summary },
    });
  });
}

/** What of each line is still reserved, in stock units. */
async function reservedLines(db: Db, companyId: string, orderId: string) {
  const lines = await db.salesOrderLine.findMany({
    where: { companyId, orderId },
    select: { id: true, itemId: true, quantity: true, factor: true },
  });
  const delivered = await deliveredQuantities(db, companyId, orderId);
  return lines.map(({ id, itemId, quantity, factor }) => ({
    itemId,
    quantity: stockQuantity(factor, quantity.minus(delivered(id)), delivered(id)),
  }));
}

/**
 * Checks the dealer's credit again and keeps the goods for this order. Going against the credit
 * rules needs its own permission and a reason, which stay on the order.
 */
export async function approveOrder(
  auth: AuthContext,
  id: string,
  meta: RequestMeta,
  { overrideReason }: ApproveInput,
) {
  const { companyId, userId, permissions } = auth;
  await prisma.$transaction(async (tx) => {
    const { dealerId, number, status } = await lockOrder(tx, auth, id, "PENDING");
    const order = await tx.salesOrder.findUniqueOrThrow({
      where: { companyId_id: { companyId, id } },
      select: { total: true, paymentDays: true, overDiscounted: true },
    });
    if (order.overDiscounted && !permissions.includes("pricingRules.approve")) {
      throw new AppError(403, "DISCOUNT_NEEDS_APPROVAL", "The discount is above the limit");
    }
    const credit = await checkCredit(tx, companyId, dealerId, order);
    const isOverride = credit.problems.length > 0;
    if (isOverride && !(overrideReason && permissions.includes("orders.override"))) {
      throw new AppError(409, "CREDIT_BLOCKED", "Against the credit rules of this dealer", {
        limit: credit.limit,
        exposure: credit.exposure,
        overdue: credit.overdue,
        problems: credit.problems,
      });
    }
    await reserveStock(tx, auth, await reservedLines(tx, companyId, id), "reserve");
    const reason = isOverride ? overrideReason : undefined;
    await tx.salesOrder.update({
      where: { companyId_id: { companyId, id } },
      data: { status: "APPROVED", approvedBy: userId, overrideReason: reason },
    });
    await auditChange(tx, auth, meta, {
      action: isOverride ? `${kind}.override` : `${kind}.approve`,
      targetType: kind,
      targetId: id,
      before: { name: number, status },
      after: {
        name: number,
        status: "APPROVED",
        ...(isOverride && { limit: credit.limit, exposure: credit.exposure, overdue: credit.overdue }),
      },
      reason,
    });
  });
}

type Step = "submit" | "send_back" | "cancel" | "close";
const steps: Record<
  Step,
  { from: string[]; to: "PENDING" | "DRAFT" | "CANCELLED" | "CLOSED" }
> = {
  submit: { from: ["DRAFT"], to: "PENDING" },
  send_back: { from: ["PENDING"], to: "DRAFT" },
  // Once something went out, only the rest can be called off.
  cancel: { from: ["DRAFT", "PENDING", "APPROVED"], to: "CANCELLED" },
  close: { from: ["PARTLY_DELIVERED"], to: "CLOSED" },
};

export async function moveOrder(
  auth: AuthContext,
  id: string,
  step: Step,
  reason: string | undefined,
  meta: RequestMeta,
) {
  const { companyId } = auth;
  const { from, to } = steps[step];
  await prisma.$transaction(async (tx) => {
    const { number, status } = await lockOrder(tx, auth, id, ...from);
    if (step === "cancel" || step === "close") {
      const waiting = await tx.delivery.count({
        where: { companyId, orderId: id, status: "DRAFT" },
      });
      if (waiting > 0) throw new AppError(409, "IN_USE", "A delivery of this order is not finished");
      if (status === "APPROVED" || status === "PARTLY_DELIVERED") {
        await reserveStock(tx, auth, await reservedLines(tx, companyId, id), "release");
      }
    }
    await tx.salesOrder.update({
      where: { companyId_id: { companyId, id } },
      data: { status: to },
    });
    await auditChange(tx, auth, meta, {
      action: `${kind}.${step}`,
      targetType: kind,
      targetId: id,
      before: { name: number, status },
      after: { name: number, status: to },
      reason,
    });
  });
}

/** Sets the status that follows from what was delivered. The caller holds the lock on the order. */
export async function refreshStatus(db: Db, companyId: string, id: string) {
  const lines = await db.salesOrderLine.findMany({
    where: { companyId, orderId: id },
    select: { id: true, quantity: true },
  });
  const delivered = await deliveredQuantities(db, companyId, id);
  const done = lines.every((line) => delivered(line.id).gte(line.quantity));
  const any = sum(lines.map((line) => delivered(line.id))).gt(0);
  await db.salesOrder.update({
    where: { companyId_id: { companyId, id } },
    data: { status: done ? "DELIVERED" : any ? "PARTLY_DELIVERED" : "APPROVED" },
  });
}

import type { Prisma } from "../../generated/prisma/client.js";
import { fromDate, toDate } from "../../lib/dates.js";
import { AppError } from "../../lib/errors.js";
import { Decimal, quantityText } from "../../lib/money.js";
import { pageMeta, toSkipTake } from "../../lib/pagination.js";
import { type Db, prisma } from "../../lib/prisma.js";
import { auditChange, type RequestMeta } from "../../services/audit.service.js";
import { createOnce, documentNotFound, lockDocument } from "../../services/document.service.js";
import { itemError } from "../../services/item-error.js";
import { moveStock, type StockMove } from "../../services/stock.service.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { dealerScope, lockDealer } from "../dealers/dealers.repository.js";
import { createInvoice } from "../invoices/create-invoice.js";
import { deliveredQuantities, refreshStatus, stockQuantity } from "../orders/orders.service.js";
import type {
  DeliveryInput,
  ListDeliveriesQuery,
  NewDeliveryInput,
} from "./deliveries.schema.js";

const kind = "challan";

/** Statuses of an order that goods can still go out for. */
const deliverable = ["APPROVED", "PARTLY_DELIVERED"];

const listFields = {
  id: true,
  number: true,
  date: true,
  status: true,
  driver: true,
  vehicle: true,
  order: {
    select: {
      id: true,
      number: true,
      dealer: { select: { id: true, code: true, name: true } },
    },
  },
  invoice: { select: { id: true, number: true } },
} satisfies Prisma.DeliverySelect;

const scope = (auth: AuthContext) =>
  ({
    companyId: auth.companyId,
    order: { dealer: dealerScope(auth) },
  }) satisfies Prisma.DeliveryWhereInput;

const present = <Row extends { date: Date; order: { dealer: object }; invoice: object | null }>(
  auth: AuthContext,
  { date, order, invoice, ...row }: Row,
) => {
  const { dealer, ...rest } = order;
  return {
    ...row,
    date: fromDate(date),
    dealer: dealer as Row["order"]["dealer"],
    order: rest as Omit<Row["order"], "dealer">,
    invoice: auth.permissions.includes("invoices.view") ? (invoice as Row["invoice"]) : null,
  };
};

export async function listDeliveries(auth: AuthContext, query: ListDeliveriesQuery) {
  const { search, status, dealerId, from, to, sort, order } = query;
  const contains = { contains: search, mode: "insensitive" } as const;
  const where: Prisma.DeliveryWhereInput = {
    AND: [
      scope(auth),
      dealerId ? { order: { dealerId } } : {},
      search
        ? {
            OR: [
              { number: contains },
              { order: { number: contains } },
              { order: { dealer: { name: contains } } },
            ],
          }
        : {},
    ],
    status,
    date: { gte: from && toDate(from), lte: to && toDate(to) },
  };
  const [rows, total] = await Promise.all([
    prisma.delivery.findMany({
      where,
      select: listFields,
      orderBy: [{ [sort]: order }, { number: order }],
      ...toSkipTake(query),
    }),
    prisma.delivery.count({ where }),
  ]);
  return { data: rows.map((row) => present(auth, row)), meta: pageMeta(query, total) };
}

export async function getDelivery(auth: AuthContext, id: string) {
  const row = await prisma.delivery.findFirst({
    where: { ...scope(auth), id },
    select: {
      ...listFields,
      contact: true,
      note: true,
      order: {
        select: { ...listFields.order.select, deliveryAddress: true },
      },
      lines: {
        select: {
          id: true,
          orderLineId: true,
          quantity: true,
          item: { select: { id: true, sku: true, name: true } },
          orderLine: {
            select: { quantity: true, position: true, unit: { select: { id: true, name: true } } },
          },
        },
        orderBy: { orderLine: { position: "asc" } },
      },
    },
  });
  if (!row) throw documentNotFound();
  const { lines, ...delivery } = row;
  return {
    ...present(auth, delivery),
    lines: lines.map(({ orderLine, quantity, ...line }) => ({
      ...line,
      unit: orderLine.unit,
      ordered: quantityText(orderLine.quantity),
      quantity: quantityText(quantity),
    })),
  };
}

/** Checks the lines against what is still to be delivered, and adds the item of each. */
async function checkLines(db: Db, companyId: string, input: DeliveryInput) {
  const order = await db.salesOrder.findUniqueOrThrow({
    where: { companyId_id: { companyId, id: input.orderId } },
    select: { date: true, lines: { select: { id: true, itemId: true, quantity: true } } },
  });
  if (input.date < fromDate(order.date)) {
    throw new AppError(422, "VALIDATION_FAILED", "Before the day of the order");
  }
  const delivered = await deliveredQuantities(db, companyId, input.orderId);
  const rows = [];
  for (const { orderLineId, quantity } of input.lines) {
    const line = order.lines.find((entry) => entry.id === orderLineId);
    if (!line) throw new AppError(422, "VALIDATION_FAILED", "Not a line of this order");
    const remaining = new Decimal(line.quantity).minus(delivered(orderLineId));
    if (remaining.lt(quantity)) {
      throw await itemError(db, companyId, line.itemId, "EXCEEDS_ORDER", "More than was ordered", {
        remaining: quantityText(remaining),
      });
    }
    rows.push({ orderLineId, quantity, itemId: line.itemId });
  }
  return rows;
}

/** Locks the dealer, the order and, when there is one, the delivery: always in this order. */
async function lockFor(db: Db, auth: AuthContext, orderId: string, id?: string) {
  const { companyId } = auth;
  const order = await db.salesOrder.findFirst({
    where: { companyId, id: orderId, dealer: dealerScope(auth) },
    select: { dealerId: true },
  });
  if (!order) throw new AppError(422, "VALIDATION_FAILED", "Unknown order");
  await lockDealer(db, companyId, order.dealerId);
  const { number: orderNumber } = await lockDocument(db, "order", companyId, orderId, ...deliverable);
  const number = id && (await lockDocument(db, kind, companyId, id, "DRAFT")).number;
  return { dealerId: order.dealerId, orderNumber, number: number || "" };
}

const toHeader = ({ date, driver, vehicle, contact, note }: DeliveryInput) => ({
  date: toDate(date),
  driver,
  vehicle,
  contact,
  note,
});

export function createDelivery(
  auth: AuthContext,
  { id, ...input }: NewDeliveryInput,
  meta: RequestMeta,
) {
  const { companyId, userId } = auth;
  return createOnce(kind, auth, meta, id, async (tx, number) => {
    const { orderNumber } = await lockFor(tx, auth, input.orderId);
    const lines = await checkLines(tx, companyId, input);
    await tx.delivery.create({
      data: {
        id,
        companyId,
        number,
        orderId: input.orderId,
        createdBy: userId,
        ...toHeader(input),
      },
    });
    await tx.deliveryLine.createMany({
      data: lines.map((line) => ({ ...line, companyId, deliveryId: id })),
    });
    return { order: orderNumber, date: input.date, lines: lines.length };
  });
}

async function findOrderOf(auth: AuthContext, id: string) {
  const row = await prisma.delivery.findFirst({
    where: { ...scope(auth), id },
    select: { orderId: true },
  });
  if (!row) throw documentNotFound();
  return row.orderId;
}

export async function updateDelivery(
  auth: AuthContext,
  id: string,
  input: DeliveryInput,
  meta: RequestMeta,
) {
  const { companyId } = auth;
  if ((await findOrderOf(auth, id)) !== input.orderId) {
    throw new AppError(422, "VALIDATION_FAILED", "A delivery stays with its order");
  }
  await prisma.$transaction(async (tx) => {
    const { number, orderNumber } = await lockFor(tx, auth, input.orderId, id);
    const lines = await checkLines(tx, companyId, input);
    await tx.delivery.update({ where: { companyId_id: { companyId, id } }, data: toHeader(input) });
    await tx.deliveryLine.deleteMany({ where: { companyId, deliveryId: id } });
    await tx.deliveryLine.createMany({
      data: lines.map((line) => ({ ...line, companyId, deliveryId: id })),
    });
    await auditChange(tx, auth, meta, {
      action: `${kind}.update`,
      targetType: kind,
      targetId: id,
      after: { name: number, order: orderNumber, date: input.date, lines: lines.length },
    });
  });
}

export async function cancelDelivery(auth: AuthContext, id: string, meta: RequestMeta) {
  const { companyId } = auth;
  await findOrderOf(auth, id);
  await prisma.$transaction(async (tx) => {
    const { number } = await lockDocument(tx, kind, companyId, id, "DRAFT");
    await tx.delivery.update({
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
 * The goods leave: stock, invoice, what the dealer owes and the cost of the goods, all together or
 * not at all. Goods that come back later are a sales return.
 */
export async function postDelivery(auth: AuthContext, id: string, meta: RequestMeta) {
  const { companyId } = auth;
  const orderId = await findOrderOf(auth, id);
  await prisma.$transaction(async (tx) => {
    const { number, dealerId } = await lockFor(tx, auth, orderId, id);
    const delivery = await tx.delivery.findUniqueOrThrow({
      where: { companyId_id: { companyId, id } },
      include: {
        lines: { include: { orderLine: true }, orderBy: { orderLine: { position: "asc" } } },
      },
    });
    const date = fromDate(delivery.date);
    await checkLines(tx, companyId, {
      ...delivery,
      date,
      lines: delivery.lines.map((line) => ({ ...line, quantity: quantityText(line.quantity) })),
    });

    const delivered = await deliveredQuantities(tx, companyId, orderId);
    const parts = delivery.lines.map(({ orderLine, quantity }) => ({
      line: orderLine,
      quantity: new Decimal(quantity),
      before: delivered(orderLine.id),
    }));
    const moves = parts.map(({ line, quantity, before }): StockMove => ({
      itemId: line.itemId,
      kind: "delivery",
      direction: "out",
      reserved: true,
      quantity: stockQuantity(line.factor, quantity, before),
    }));
    const costs = await moveStock(
      tx,
      auth,
      { date, sourceType: kind, sourceId: id, sourceNumber: number },
      moves,
    );
    const invoice = await createInvoice(tx, auth, {
      deliveryId: id,
      orderId,
      dealerId,
      date,
      parts: parts.map((part, index) => ({ ...part, cost: costs[index]! })),
    });
    await tx.delivery.update({
      where: { companyId_id: { companyId, id } },
      data: { status: "POSTED" },
    });
    await refreshStatus(tx, companyId, orderId);
    await auditChange(tx, auth, meta, {
      action: `${kind}.post`,
      targetType: kind,
      targetId: id,
      after: { name: number, invoice: invoice.number, total: invoice.total },
    });
  });
}

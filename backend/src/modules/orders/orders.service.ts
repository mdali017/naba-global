import { randomUUID } from "node:crypto";
import type { Prisma } from "../../generated/prisma/client.js";
import { fromDate, toDate } from "../../lib/dates.js";
import { AppError } from "../../lib/errors.js";
import { costText, Decimal, moneyText, quantityText, roundMoney, sum } from "../../lib/money.js";
import { pageMeta, toSkipTake } from "../../lib/pagination.js";
import { type Db, prisma } from "../../lib/prisma.js";
import { auditChange, type RequestMeta } from "../../services/audit.service.js";
import { creditLines, useCredit } from "../../services/dealer-credit.service.js";
import { createOnce, documentNotFound, lockDocument } from "../../services/document.service.js";
import { postJournal } from "../../services/ledger.service.js";
import { takeNumber } from "../../services/sequence.service.js";
import { itemStock, reserveStock } from "../../services/stock.service.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { dealerScope, lockDealer } from "../dealers/dealers.repository.js";
import { assertMoneyAccount } from "../money-accounts/check-account.js";
import { checkCredit } from "./credit.service.js";
import { priceInput } from "./order-pricing.js";
import type {
  ApproveInput,
  ListOrdersQuery,
  NewOrderInput,
  OrderDisplayStatus,
  OrderInput,
} from "./orders.schema.js";

const kind = "order";

const simpleFilterSet = new Set<string>(["PROCESSING", "COMPLETE", "CANCELLED"]);

type OrderStatusSeed = {
  id: string;
  number: string;
  dealerId: string;
  status: string;
  total: Prisma.Decimal;
};

type OrderDisplayState = {
  displayStatus: OrderDisplayStatus;
  paidAmount: Decimal;
  dueAmount: Decimal;
};

/**
 * Computes the simple 3-state order status from live DB state:
 * - CANCELLED when the order was cancelled OR has a posted sales return on any of its invoices
 * - COMPLETE when due is 0 (deduplicated POSTED payments linked via order note or invoice allocation)
 * - PROCESSING otherwise (including pending cheques, which never reduce due)
 */
export async function computeOrderDisplayStates(
  db: Db,
  companyId: string,
  orders: OrderStatusSeed[],
): Promise<Map<string, OrderDisplayState>> {
  const result = new Map<string, OrderDisplayState>();
  if (orders.length === 0) return result;

  const orderIds = orders.map((order) => order.id);
  const orderNotes = orders.map((order) => `Order ${order.number}`);

  const [postedReturns, notePayments, invoices] = await Promise.all([
    db.salesReturn.findMany({
      where: { companyId, status: "POSTED", invoice: { orderId: { in: orderIds } } },
      select: { invoice: { select: { orderId: true } } },
    }),
    db.dealerPayment.findMany({
      where: { companyId, status: "POSTED", note: { in: orderNotes } },
      select: { id: true, dealerId: true, note: true, amount: true },
    }),
    db.invoice.findMany({
      where: { companyId, orderId: { in: orderIds } },
      select: { id: true, orderId: true },
    }),
  ]);

  const returnedOrderIds = new Set(postedReturns.map((row) => row.invoice.orderId));
  const notePaymentsByOrder = new Map<string, { id: string; dealerId: string; amount: Decimal }[]>();
  for (const payment of notePayments) {
    if (!payment.note) continue;
    const list = notePaymentsByOrder.get(payment.note) ?? [];
    list.push({ id: payment.id, dealerId: payment.dealerId, amount: new Decimal(payment.amount) });
    notePaymentsByOrder.set(payment.note, list);
  }

  const invoiceToOrder = new Map(invoices.map((invoice) => [invoice.id, invoice.orderId]));
  const allocPaymentsByOrder = new Map<string, Map<string, Decimal>>();
  if (invoices.length > 0) {
    const allocations = await db.dealerAllocation.findMany({
      where: {
        companyId,
        target: "INVOICE",
        targetId: { in: invoices.map((invoice) => invoice.id) },
        source: "PAYMENT",
        voidedAt: null,
      },
      select: { sourceId: true, targetId: true, amount: true },
    });
    if (allocations.length > 0) {
      const paymentIds = [...new Set(allocations.map((row) => row.sourceId))];
      const postedIds = new Set(
        (
          await db.dealerPayment.findMany({
            where: { companyId, id: { in: paymentIds }, status: "POSTED" },
            select: { id: true },
          })
        ).map((row) => row.id),
      );
      for (const allocation of allocations) {
        if (!postedIds.has(allocation.sourceId)) continue;
        const orderId = invoiceToOrder.get(allocation.targetId);
        if (!orderId) continue;
        const perPayment = allocPaymentsByOrder.get(orderId) ?? new Map<string, Decimal>();
        perPayment.set(
          allocation.sourceId,
          (perPayment.get(allocation.sourceId) ?? new Decimal(0)).plus(allocation.amount),
        );
        allocPaymentsByOrder.set(orderId, perPayment);
      }
    }
  }

  for (const order of orders) {
    const total = new Decimal(order.total);
    const seen = new Map<string, Decimal>();
    for (const payment of notePaymentsByOrder.get(`Order ${order.number}`) ?? []) {
      if (payment.dealerId === order.dealerId) seen.set(payment.id, payment.amount);
    }
    for (const [paymentId, allocated] of allocPaymentsByOrder.get(order.id) ?? []) {
      if (!seen.has(paymentId)) seen.set(paymentId, allocated);
    }
    const paidAmount = sum([...seen.values()]);
    const dueAmount = Decimal.max(total.minus(paidAmount), 0);
    const displayStatus: OrderDisplayStatus =
      order.status === "CANCELLED" || returnedOrderIds.has(order.id)
        ? "CANCELLED"
        : dueAmount.lte(0)
          ? "COMPLETE"
          : "PROCESSING";
    result.set(order.id, { displayStatus, paidAmount, dueAmount });
  }
  return result;
}

const listFields = {
  id: true,
  number: true,
  date: true,
  deliveryDate: true,
  status: true,
  total: true,
  dealer: { select: { id: true, code: true, name: true } },
  salesExecutive: { select: { user: { select: { id: true, name: true } } } },
  lines: {
    select: {
      id: true,
      quantity: true,
      item: { select: { id: true, name: true, sku: true } },
      unit: { select: { id: true, name: true } },
    },
    orderBy: { position: "asc" },
  },
} satisfies Prisma.SalesOrderSelect;

function orderBaseWhere(auth: AuthContext, query: ListOrdersQuery): Prisma.SalesOrderWhereInput {
  const { search, dealerId, from, to } = query;
  const contains = { contains: search, mode: "insensitive" } as const;
  return {
    companyId: auth.companyId,
    dealer: dealerScope(auth),
    dealerId,
    date: { gte: from && toDate(from), lte: to && toDate(to) },
    OR: search
      ? [
          { number: contains },
          { dealer: { name: contains } },
          { lines: { some: { item: { name: contains } } } },
          { lines: { some: { item: { sku: contains } } } },
        ]
      : undefined,
  };
}

export async function listOrders(
  auth: AuthContext,
  query: ListOrdersQuery,
  page: { skip: number; take: number } = toSkipTake(query),
) {
  const { status, open, sort, order } = query;
  const baseWhere = orderBaseWhere(auth, query);
  const orderBy = [{ [sort]: order }, { number: order }] as const;

  let rows: Prisma.SalesOrderGetPayload<{ select: typeof listFields }>[];
  let total: number;
  let states: Map<string, OrderDisplayState>;

  if (!open && status && simpleFilterSet.has(status)) {
    const candidates = await prisma.salesOrder.findMany({
      where: baseWhere,
      select: { id: true, number: true, dealerId: true, status: true, total: true },
      orderBy: [...orderBy],
    });
    const allStates = await computeOrderDisplayStates(prisma, auth.companyId, candidates);
    const matchingIds = candidates
      .filter((candidate) => allStates.get(candidate.id)?.displayStatus === status)
      .map((candidate) => candidate.id);
    total = matchingIds.length;
    const pageIds = matchingIds.slice(page.skip, page.skip + page.take);
    const fetched =
      pageIds.length > 0
        ? await prisma.salesOrder.findMany({
            where: { companyId: auth.companyId, id: { in: pageIds } },
            select: listFields,
          })
        : [];
    const byId = new Map(fetched.map((row) => [row.id, row]));
    rows = pageIds.flatMap((id) => {
      const found = byId.get(id);
      return found ? [found] : [];
    });
    states = allStates;
  } else {
    const where: Prisma.SalesOrderWhereInput = {
      ...baseWhere,
      status: open
        ? { in: ["APPROVED", "PARTLY_DELIVERED"] }
        : (status as Prisma.SalesOrderWhereInput["status"]),
    };
    [rows, total] = await Promise.all([
      prisma.salesOrder.findMany({
        where,
        select: listFields,
        orderBy: [...orderBy],
        ...page,
      }),
      prisma.salesOrder.count({ where }),
    ]);
    states = await computeOrderDisplayStates(
      prisma,
      auth.companyId,
      rows.map((row) => ({
        id: row.id,
        number: row.number,
        dealerId: row.dealer.id,
        status: row.status,
        total: row.total,
      })),
    );
  }

  const data = rows.map(({ date, deliveryDate, total: value, salesExecutive, lines, ...row }) => {
    const state = states.get(row.id) ?? {
      displayStatus: "PROCESSING" as const,
      paidAmount: new Decimal(0),
      dueAmount: new Decimal(value),
    };
    return {
      ...row,
      lines: lines.map((line) => ({
        id: line.id,
        item: line.item,
        unit: line.unit,
        quantity: quantityText(line.quantity),
      })),
      displayStatus: state.displayStatus,
      paidAmount: moneyText(state.paidAmount),
      dueAmount: moneyText(state.dueAmount),
      date: fromDate(date),
      deliveryDate: deliveryDate && fromDate(deliveryDate),
      salesExecutive: salesExecutive?.user ?? null,
      total: moneyText(value),
    };
  });
  return { data, meta: pageMeta(query, total) };
}

/**
 * Filter-aware order summary for the /orders KPI cards.
 * Active totals (totalAmount, totalPaid, totalDue) exclude CANCELLED display-status orders.
 */
export async function getOrdersSummary(auth: AuthContext, query: ListOrdersQuery) {
  const { status, open } = query;
  const isSimpleFilter = !open && Boolean(status && simpleFilterSet.has(status));
  const where: Prisma.SalesOrderWhereInput = {
    ...orderBaseWhere(auth, query),
    status: open
      ? { in: ["APPROVED", "PARTLY_DELIVERED"] }
      : !isSimpleFilter
        ? (status as Prisma.SalesOrderWhereInput["status"])
        : undefined,
  };
  const candidates = await prisma.salesOrder.findMany({
    where,
    select: { id: true, number: true, dealerId: true, status: true, total: true },
  });
  const states = await computeOrderDisplayStates(prisma, auth.companyId, candidates);

  let totalOrders = 0;
  let processingCount = 0;
  let completeCount = 0;
  let cancelledCount = 0;
  let dueOrderCount = 0;
  let totalAmount = new Decimal(0);
  let totalPaid = new Decimal(0);
  let totalDue = new Decimal(0);

  for (const order of candidates) {
    const state = states.get(order.id);
    if (!state) continue;
    if (isSimpleFilter && state.displayStatus !== status) continue;
    totalOrders += 1;
    if (state.displayStatus === "CANCELLED") {
      cancelledCount += 1;
      continue;
    }
    if (state.displayStatus === "COMPLETE") completeCount += 1;
    else processingCount += 1;
    totalAmount = totalAmount.plus(order.total);
    totalPaid = totalPaid.plus(state.paidAmount);
    totalDue = totalDue.plus(state.dueAmount);
    if (state.dueAmount.gt(0)) dueOrderCount += 1;
  }

  const collectedPercent = totalAmount.gt(0)
    ? roundMoney(totalPaid.times(100).dividedBy(totalAmount)).toFixed(2)
    : null;

  return {
    totalOrders,
    processingCount,
    completeCount,
    cancelledCount,
    dueOrderCount,
    totalAmount: moneyText(totalAmount),
    totalPaid: moneyText(totalPaid),
    totalDue: moneyText(totalDue),
    collectedPercent,
  };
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
  const displayStates = await computeOrderDisplayStates(prisma, companyId, [
    { id: order.id, number: order.number, dealerId: order.dealer.id, status: order.status, total: order.total },
  ]);
  const displayState = displayStates.get(order.id) ?? {
    displayStatus: "PROCESSING" as const,
    paidAmount: new Decimal(0),
    dueAmount: new Decimal(order.total),
  };
  const isOpen = order.status === "APPROVED" || order.status === "PARTLY_DELIVERED";
  const isWaiting = order.status === "DRAFT" || order.status === "PENDING";
  const mayDo = (permission: "dealers.view" | "invoices.view" | "payments.view") =>
    auth.permissions.includes(permission);
  const payments = mayDo("payments.view")
    ? await prisma.dealerPayment.findMany({
        where: {
          companyId,
          dealerId: order.dealer.id,
          note: `Order ${order.number}`,
          status: { in: ["CLAIMED", "PENDING_CLEARANCE", "POSTED"] },
        },
        select: { id: true, number: true, date: true, amount: true, status: true, method: true },
        orderBy: { number: "asc" },
      })
    : [];

  return {
    ...order,
    displayStatus: displayState.displayStatus,
    paidAmount: moneyText(displayState.paidAmount),
    dueAmount: moneyText(displayState.dueAmount),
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
    payments: payments.map((entry) => ({
      ...entry,
      date: fromDate(entry.date),
      amount: moneyText(entry.amount),
    })),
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

async function snapshotLineCosts<
  T extends { itemId: string; quantity: string; factor: string },
>(db: Db, companyId: string, lines: T[]) {
  const itemIds = [...new Set(lines.map((line) => line.itemId))];
  const [stock, items] = await Promise.all([
    itemStock(db, companyId, itemIds),
    db.item.findMany({
      where: { companyId, id: { in: itemIds } },
      select: { id: true, defaultCost: true },
    }),
  ]);
  const defaults = new Map(items.map((item) => [item.id, new Decimal(item.defaultCost)]));
  return lines.map((line) => {
    const current = stock.get(line.itemId);
    const unit =
      current && current.quantity.gt(0) && current.value.gt(0)
        ? current.value.dividedBy(current.quantity)
        : (defaults.get(line.itemId) ?? new Decimal(0));
    const stockQty = new Decimal(line.quantity).times(line.factor);
    return {
      ...line,
      unitCost: costText(unit),
      costAmount: moneyText(roundMoney(stockQty.times(unit))),
    };
  });
}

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
  const costedLines = await snapshotLineCosts(db, companyId, lines);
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
    lines: costedLines,
    summary: {
      dealer: dealer.name,
      date: input.date,
      total: totals.total,
      discount: totals.discountAmount,
      lines: lines.length,
    },
  };
}

export function createOrder(
  auth: AuthContext,
  { id, payment, ...input }: NewOrderInput,
  meta: RequestMeta,
) {
  const { companyId, userId, permissions, assignedOnly } = auth;
  if (payment && !permissions.includes("payments.create")) {
    throw new AppError(403, "FORBIDDEN", "Needs permission payments.create");
  }
  return createOnce(kind, auth, meta, id, async (tx, number) => {
    const { header, lines, summary } = await toRow(tx, auth, input);
    await tx.salesOrder.create({ data: { id, companyId, number, createdBy: userId, ...header } });
    await tx.salesOrderLine.createMany({
      data: lines.map((line) => ({ ...line, companyId, orderId: id })),
    });
    if (!payment) return summary;

    await lockDealer(tx, companyId, header.dealerId);
    await assertMoneyAccount(tx, companyId, payment);
    const paymentId = randomUUID();
    const receiptNumber = await takeNumber(tx, companyId, "receipt");
    const isCheque = payment.method === "CHEQUE";
    const mayPost = permissions.includes("payments.post");
    const status = mayPost ? (isCheque ? "PENDING_CLEARANCE" : "POSTED") : "CLAIMED";
    const amount = new Decimal(payment.amount);

    await tx.dealerPayment.create({
      data: {
        id: paymentId,
        companyId,
        number: receiptNumber,
        dealerId: header.dealerId,
        date: header.date,
        amount: moneyText(amount),
        method: payment.method,
        accountId: payment.accountId,
        reference: payment.reference,
        chequeDate: isCheque && payment.chequeDate ? toDate(payment.chequeDate) : null,
        bankName: isCheque ? payment.bankName : null,
        collectorId: assignedOnly ? userId : (header.salesExecutiveId ?? null),
        note: `Order ${number}`,
        status,
        ...(status === "POSTED" && { postedOn: header.date }),
        createdBy: userId,
      },
    });
    let advance: string | undefined;
    if (status === "POSTED") {
      const used = await useCredit(tx, auth, {
        source: "PAYMENT",
        sourceId: paymentId,
        dealerId: header.dealerId,
        available: amount,
        date: input.date,
      });
      await postJournal(tx, auth, {
        date: input.date,
        sourceType: "receipt",
        sourceId: paymentId,
        sourceNumber: receiptNumber,
        event: "post",
        description: payment.reference ?? `Order ${number}`,
        lines: [{ accountId: payment.accountId, debit: amount }, ...creditLines(header.dealerId, amount, used)],
      });
      advance = moneyText(amount.minus(used));
    }
    await auditChange(tx, auth, meta, {
      action: status === "POSTED" ? "receipt.post" : status === "PENDING_CLEARANCE" ? "receipt.accept" : "receipt.create",
      targetType: "receipt",
      targetId: paymentId,
      after: {
        name: receiptNumber,
        order: number,
        dealer: summary.dealer,
        amount: moneyText(amount),
        method: payment.method,
        status,
        ...(advance && { advance }),
      },
    });
    return { ...summary, receipt: receiptNumber };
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

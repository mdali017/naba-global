import { randomUUID } from "node:crypto";
import type { Prisma } from "../../generated/prisma/client.js";
import { fromDate, toDate, today } from "../../lib/dates.js";
import { AppError } from "../../lib/errors.js";
import { costText, Decimal, moneyText, quantityText, roundMoney, sum } from "../../lib/money.js";
import { pageMeta, toSkipTake } from "../../lib/pagination.js";
import { type Db, isUniqueViolation, prisma } from "../../lib/prisma.js";
import { auditChange, type RequestMeta } from "../../services/audit.service.js";
import { createOnce, documentNotFound, lockDocument } from "../../services/document.service.js";
import { postJournal } from "../../services/ledger.service.js";
import { takeNumber } from "../../services/sequence.service.js";
import { moveStock } from "../../services/stock.service.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { stockLines } from "../goods-receipts/goods-receipts.service.js";
import { assertMoneyAccount } from "../money-accounts/check-account.js";
import { loadItems } from "../products/item-units.js";
import { settledAmounts } from "../supplier-bills/open-items.js";
import { lockSupplier } from "../suppliers/suppliers.repository.js";
import { netOf, orderTotals, stockCosts, taxOf } from "./purchase-orders.math.js";
import type {
  ListOrdersQuery,
  NewDirectPurchaseInput,
  NewOrderInput,
  OrderInput,
  PayPurchaseInput,
  PurchasePaymentStatus,
} from "./purchase-orders.schema.js";

const seesCost = (auth: AuthContext) => auth.permissions.includes("cost.view");
const invoiceTaken = () =>
  new AppError(409, "INVOICE_TAKEN", "This invoice of the supplier was already entered");

const listFields = {
  id: true,
  number: true,
  date: true,
  expectedDate: true,
  status: true,
  landedCost: true,
  supplier: { select: { id: true, code: true, name: true } },
  lines: {
    select: {
      id: true,
      quantity: true,
      unitCost: true,
      discount: true,
      taxRate: true,
      item: { select: { id: true, name: true, sku: true } },
      unit: { select: { id: true, name: true } },
    },
    orderBy: { position: "asc" },
  },
  receipts: {
    where: { status: "POSTED" },
    select: {
      bill: {
        select: {
          id: true,
          number: true,
          netAmount: true,
          taxAmount: true,
          status: true,
        },
      },
    },
  },
} satisfies Prisma.PurchaseOrderSelect;

type OrderListRow = Prisma.PurchaseOrderGetPayload<{ select: typeof listFields }>;

type OrderMoneyState = {
  hasBill: boolean;
  billTotal: Decimal;
  paidAmount: Decimal;
  returnedAmount: Decimal;
  dueAmount: Decimal;
  paymentStatus: PurchasePaymentStatus;
};

async function computeOrderMoneyStates(
  db: Db,
  companyId: string,
  rows: Pick<OrderListRow, "id" | "status" | "landedCost" | "lines" | "receipts">[],
) {
  const billIds = [
    ...new Set(
      rows.flatMap((row) =>
        row.receipts.flatMap((receipt) =>
          receipt.bill && receipt.bill.status === "POSTED" ? [receipt.bill.id] : [],
        ),
      ),
    ),
  ];
  const settled =
    billIds.length > 0
      ? await settledAmounts(db, companyId, billIds)
      : () => ({ paid: new Decimal(0), returned: new Decimal(0) });

  const map = new Map<string, OrderMoneyState>();
  for (const row of rows) {
    const orderTotal = orderTotals(row.lines, row.landedCost).total;
    if (row.status === "CANCELLED") {
      map.set(row.id, {
        hasBill: false,
        billTotal: new Decimal(0),
        paidAmount: new Decimal(0),
        returnedAmount: new Decimal(0),
        dueAmount: new Decimal(0),
        paymentStatus: "CANCELLED",
      });
      continue;
    }
    const billsById = new Map<string, { netAmount: Prisma.Decimal; taxAmount: Prisma.Decimal }>();
    for (const receipt of row.receipts) {
      if (receipt.bill && receipt.bill.status === "POSTED") {
        billsById.set(receipt.bill.id, receipt.bill);
      }
    }
    if (billsById.size === 0) {
      map.set(row.id, {
        hasBill: false,
        billTotal: orderTotal,
        paidAmount: new Decimal(0),
        returnedAmount: new Decimal(0),
        dueAmount: orderTotal,
        paymentStatus: orderTotal.lte(0) ? "PAID" : "DUE",
      });
      continue;
    }
    let billTotal = new Decimal(0);
    let paidAmount = new Decimal(0);
    let returnedAmount = new Decimal(0);
    for (const [billId, bill] of billsById) {
      billTotal = billTotal.plus(bill.netAmount).plus(bill.taxAmount);
      const entry = settled(billId);
      paidAmount = paidAmount.plus(entry.paid);
      returnedAmount = returnedAmount.plus(entry.returned);
    }
    const dueAmount = Decimal.max(billTotal.minus(paidAmount).minus(returnedAmount), 0);
    const paymentStatus: PurchasePaymentStatus = dueAmount.lte(0)
      ? "PAID"
      : paidAmount.gt(0)
        ? "PARTIAL"
        : "DUE";
    map.set(row.id, {
      hasBill: true,
      billTotal,
      paidAmount,
      returnedAmount,
      dueAmount,
      paymentStatus,
    });
  }
  return map;
}

function purchaseBaseWhere(auth: AuthContext, query: ListOrdersQuery): Prisma.PurchaseOrderWhereInput {
  const { search, status, open, supplierId, from, to } = query;
  const contains = { contains: search, mode: "insensitive" } as const;
  return {
    companyId: auth.companyId,
    status: open ? { in: ["APPROVED", "PARTLY_RECEIVED"] } : status,
    supplierId,
    date: { gte: from && toDate(from), lte: to && toDate(to) },
    OR: search
      ? [
          { number: contains },
          { supplier: { name: contains } },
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
  const { paymentStatus, sort, order } = query;
  const where = purchaseBaseWhere(auth, query);
  const orderBy = [{ [sort]: order }, { number: order }] as const;
  const withCost = seesCost(auth);

  let rows: OrderListRow[];
  let total: number;
  let states: Map<string, OrderMoneyState>;

  if (paymentStatus) {
    const candidates = await prisma.purchaseOrder.findMany({
      where,
      select: listFields,
      orderBy: [...orderBy],
    });
    const allStates = await computeOrderMoneyStates(prisma, auth.companyId, candidates);
    const matched = candidates.filter(
      (candidate) => allStates.get(candidate.id)?.paymentStatus === paymentStatus,
    );
    total = matched.length;
    rows = matched.slice(page.skip, page.skip + page.take);
    states = allStates;
  } else {
    [rows, total] = await Promise.all([
      prisma.purchaseOrder.findMany({
        where,
        select: listFields,
        orderBy: [...orderBy],
        ...page,
      }),
      prisma.purchaseOrder.count({ where }),
    ]);
    states = await computeOrderMoneyStates(prisma, auth.companyId, rows);
  }

  const data = rows.map(({ lines, landedCost, date, expectedDate, receipts: _receipts, ...row }) => {
    const state = states.get(row.id)!;
    return {
      ...row,
      date: fromDate(date),
      expectedDate: expectedDate && fromDate(expectedDate),
      lines: lines.map((line) => ({
        id: line.id,
        item: line.item,
        unit: line.unit,
        quantity: quantityText(line.quantity),
      })),
      hasBill: state.hasBill,
      paymentStatus: state.paymentStatus,
      ...(withCost && {
        total: moneyText(orderTotals(lines, landedCost).total),
        paidAmount: moneyText(state.paidAmount),
        dueAmount: moneyText(state.dueAmount),
      }),
    };
  });
  return { data, meta: pageMeta(query, total) };
}

/** Filter-aware summary for the simple Purchase KPI cards. Requires cost.view. */
export async function getPurchaseSummary(auth: AuthContext, query: ListOrdersQuery) {
  assertSeesCost(auth);
  const { paymentStatus } = query;
  const where = purchaseBaseWhere(auth, query);
  const candidates = await prisma.purchaseOrder.findMany({
    where,
    select: listFields,
  });
  const states = await computeOrderMoneyStates(prisma, auth.companyId, candidates);

  let totalPurchases = 0;
  let paidCount = 0;
  let partialCount = 0;
  let dueCount = 0;
  let cancelledCount = 0;
  let totalAmount = new Decimal(0);
  let totalPaid = new Decimal(0);
  let totalDue = new Decimal(0);

  for (const row of candidates) {
    const state = states.get(row.id)!;
    if (paymentStatus && state.paymentStatus !== paymentStatus) continue;
    totalPurchases += 1;
    if (state.paymentStatus === "CANCELLED") {
      cancelledCount += 1;
      continue;
    }
    if (state.paymentStatus === "PAID") paidCount += 1;
    else if (state.paymentStatus === "PARTIAL") partialCount += 1;
    else dueCount += 1;
    const amount = orderTotals(row.lines, row.landedCost).total;
    totalAmount = totalAmount.plus(amount);
    totalPaid = totalPaid.plus(state.paidAmount);
    totalDue = totalDue.plus(state.dueAmount);
  }

  const paidPercent = totalAmount.gt(0)
    ? roundMoney(totalPaid.times(100).dividedBy(totalAmount)).toFixed(2)
    : null;

  return {
    totalPurchases,
    paidCount,
    partialCount,
    dueCount,
    cancelledCount,
    purchasesWithDueCount: partialCount + dueCount,
    totalAmount: moneyText(totalAmount),
    totalPaid: moneyText(totalPaid),
    totalDue: moneyText(totalDue),
    paidPercent,
  };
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
        select: {
          id: true,
          number: true,
          date: true,
          status: true,
          bill: {
            select: {
              id: true,
              number: true,
              netAmount: true,
              taxAmount: true,
              status: true,
            },
          },
        },
        orderBy: { number: "asc" },
      },
    },
  });
  if (!row) throw documentNotFound();
  const received = await receivedQuantities(prisma, companyId, id);
  const moneyStates = await computeOrderMoneyStates(prisma, companyId, [row]);
  const money = moneyStates.get(row.id)!;
  const { lines, landedCost, receipts, date, expectedDate, ...order } = row;
  const totals = orderTotals(lines, landedCost);
  const withCost = seesCost(auth);
  const billIds = [
    ...new Set(
      receipts.flatMap((receipt) =>
        receipt.bill && receipt.bill.status === "POSTED" ? [receipt.bill.id] : [],
      ),
    ),
  ];
  const payments =
    billIds.length > 0 && auth.permissions.includes("supplierPayments.view")
      ? await prisma.supplierPayment.findMany({
          where: {
            companyId,
            status: "POSTED",
            allocations: { some: { billId: { in: billIds } } },
          },
          select: {
            id: true,
            number: true,
            date: true,
            amount: true,
            method: true,
            reference: true,
            account: { select: { id: true, name: true } },
            allocations: { where: { billId: { in: billIds } }, select: { amount: true } },
          },
          orderBy: { number: "asc" },
        })
      : [];

  return {
    ...order,
    date: fromDate(date),
    expectedDate: expectedDate && fromDate(expectedDate),
    hasBill: money.hasBill,
    paymentStatus: money.paymentStatus,
    receipts: receipts.map(({ bill: _bill, ...receipt }) => ({
      ...receipt,
      date: fromDate(receipt.date),
    })),
    ...(withCost && {
      landedCost: moneyText(landedCost),
      netAmount: moneyText(totals.net),
      taxAmount: moneyText(totals.tax),
      total: moneyText(totals.total),
      paidAmount: moneyText(money.paidAmount),
      dueAmount: moneyText(money.dueAmount),
      payments: payments.map(({ date: payDate, amount: _amt, allocations, ...payment }) => ({
        ...payment,
        date: fromDate(payDate),
        amount: moneyText(sum(allocations.map((allocation) => allocation.amount))),
      })),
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

/**
 * Simple one-step direct purchase (no approval needed). Atomically creates and posts:
 * 1) PurchaseOrder (RECEIVED)
 * 2) GoodsReceipt (POSTED) -> increases stock immediately + DR stock / CR GRNI
 * 3) SupplierBill (POSTED) -> clears GRNI + records Supplier AP (DR GRNI + VAT / CR AP)
 * 4) Optional SupplierPayment (POSTED) -> deducts Cash/Bank + reduces Supplier Due
 */
export async function createDirectPurchase(
  auth: AuthContext,
  { id, invoiceNumber, payment, ...input }: NewDirectPurchaseInput,
  meta: RequestMeta,
) {
  assertSeesCost(auth);
  if (payment && !auth.permissions.includes("supplierPayments.create")) {
    throw new AppError(403, "FORBIDDEN", "Needs permission supplierPayments.create");
  }
  const { companyId, userId } = auth;
  try {
    return await createOnce("purchaseOrder", auth, meta, id, async (tx, orderNumber) => {
      await lockSupplier(tx, companyId, input.supplierId);
      const { supplier, factors } = await check(tx, companyId, input);
      if (payment) await assertMoneyAccount(tx, companyId, payment);

      await tx.purchaseOrder.create({
        data: {
          id,
          companyId,
          number: orderNumber,
          createdBy: userId,
          approvedBy: userId,
          status: "RECEIVED",
          ...toHeader(input),
        },
      });
      await tx.purchaseOrderLine.createMany({ data: toLines(companyId, id, input, factors) });
      const createdLines = await tx.purchaseOrderLine.findMany({
        where: { companyId, orderId: id },
        select: { id: true, itemId: true, quantity: true },
        orderBy: { position: "asc" },
      });

      const totals = orderTotals(input.lines, input.landedCost);
      const rawGoodsTotal = totals.net.plus(totals.landedCost);
      const costs = stockCosts(input.lines, input.landedCost);
      const lineValues = costs.map((cost) => roundMoney(cost));
      const diff = rawGoodsTotal.minus(sum(lineValues));
      if (!diff.isZero() && lineValues.length > 0) {
        lineValues[lineValues.length - 1] = lineValues[lineValues.length - 1]!.plus(diff);
      }

      const receiptId = randomUUID();
      const receiptNumber = await takeNumber(tx, companyId, "goodsReceipt");
      const receiptDate = toDate(input.date);
      await tx.goodsReceipt.create({
        data: {
          id: receiptId,
          companyId,
          orderId: id,
          number: receiptNumber,
          date: receiptDate,
          challanNumber: invoiceNumber ?? null,
          note: input.note ?? null,
          status: "POSTED",
          createdBy: userId,
        },
      });
      await tx.goodsReceiptLine.createMany({
        data: createdLines.map((line, index) => ({
          companyId,
          receiptId,
          orderLineId: line.id,
          itemId: line.itemId,
          accepted: line.quantity,
          damaged: "0",
          rejected: "0",
          value: moneyText(lineValues[index]!),
        })),
      });

      const receiptSource = {
        date: input.date,
        sourceType: "goodsReceipt",
        sourceId: receiptId,
        sourceNumber: receiptNumber,
      };
      await moveStock(
        tx,
        auth,
        receiptSource,
        createdLines.map((line, index) => ({
          itemId: line.itemId,
          kind: "receipt",
          direction: "in",
          quantity: new Decimal(line.quantity).times(factors[index]!).toDecimalPlaces(4),
          value: lineValues[index]!,
        })),
      );
      if (!rawGoodsTotal.isZero()) {
        const groupedStock = await stockLines(
          tx,
          companyId,
          createdLines.map((line, index) => ({ itemId: line.itemId, value: lineValues[index]! })),
        );
        await postJournal(tx, auth, {
          ...receiptSource,
          event: "post",
          lines: [
            ...groupedStock.map(({ account, value }) => ({ account, debit: value })),
            { account: "receivedNotInvoiced", credit: rawGoodsTotal },
          ],
        });
      }

      const billId = randomUUID();
      const billNumber = await takeNumber(tx, companyId, "supplierBill");
      const billInvoiceNumber = invoiceNumber || orderNumber;
      await tx.supplierBill.create({
        data: {
          id: billId,
          companyId,
          number: billNumber,
          supplierId: input.supplierId,
          invoiceNumber: billInvoiceNumber,
          date: receiptDate,
          dueDate: receiptDate,
          netAmount: moneyText(rawGoodsTotal),
          taxAmount: moneyText(totals.tax),
          note: input.note ?? null,
          status: "POSTED",
          createdBy: userId,
        },
      });
      await tx.goodsReceipt.update({
        where: { companyId_id: { companyId, id: receiptId } },
        data: { billId },
      });
      if (!totals.total.isZero() || !rawGoodsTotal.isZero()) {
        await postJournal(tx, auth, {
          date: input.date,
          sourceType: "supplierBill",
          sourceId: billId,
          sourceNumber: billNumber,
          event: "post",
          description: billInvoiceNumber,
          lines: [
            { account: "receivedNotInvoiced", debit: rawGoodsTotal },
            { account: "inputTax", debit: totals.tax },
            { account: "payables", credit: totals.total, supplierId: input.supplierId },
          ],
        });
      }

      if (payment) {
        const payAmount = new Decimal(payment.amount);
        const paid = Decimal.min(payAmount, totals.total);
        const advance = payAmount.minus(paid);
        const payId = randomUUID();
        const payNumber = await takeNumber(tx, companyId, "supplierPayment");
        const payDate = payment.date ?? input.date;
        await tx.supplierPayment.create({
          data: {
            id: payId,
            companyId,
            number: payNumber,
            supplierId: input.supplierId,
            date: toDate(payDate),
            amount: moneyText(payAmount),
            method: payment.method,
            accountId: payment.accountId,
            reference: payment.reference ?? null,
            note: payment.note ?? `Purchase ${orderNumber}`,
            status: "POSTED",
            createdBy: userId,
          },
        });
        if (paid.gt(0)) {
          await tx.supplierAllocation.create({
            data: { companyId, paymentId: payId, billId, amount: moneyText(paid) },
          });
        }
        await postJournal(tx, auth, {
          date: payDate,
          sourceType: "supplierPayment",
          sourceId: payId,
          sourceNumber: payNumber,
          event: "post",
          description: payment.reference ?? `Purchase ${orderNumber}`,
          lines: [
            { account: "payables", debit: paid, supplierId: input.supplierId },
            { account: "supplierAdvances", debit: advance, supplierId: input.supplierId },
            { accountId: payment.accountId, credit: payAmount },
          ],
        });
      }

      return {
        ...summary(supplier, input),
        direct: true,
        ...(payment && { paid: moneyText(payment.amount) }),
      };
    });
  } catch (error) {
    throw isUniqueViolation(error) ? invoiceTaken() : error;
  }
}

/** Records a payment directly against a purchase order's posted supplier bill(s). */
export function payPurchase(
  auth: AuthContext,
  orderId: string,
  { id, ...input }: PayPurchaseInput,
  meta: RequestMeta,
) {
  const { companyId, userId } = auth;
  return createOnce("supplierPayment", auth, meta, id, async (tx, paymentNumber) => {
    const order = await tx.purchaseOrder.findFirst({
      where: { companyId, id: orderId },
      select: {
        number: true,
        supplierId: true,
        status: true,
        receipts: {
          where: { status: "POSTED" },
          select: {
            bill: {
              select: {
                id: true,
                number: true,
                dueDate: true,
                netAmount: true,
                taxAmount: true,
                status: true,
              },
            },
          },
        },
      },
    });
    if (!order) throw documentNotFound();
    if (order.status === "CANCELLED") {
      throw new AppError(409, "WRONG_STATUS", "This purchase was cancelled");
    }
    await lockSupplier(tx, companyId, order.supplierId);
    await assertMoneyAccount(tx, companyId, input);

    const billsById = new Map<
      string,
      { id: string; number: string; dueDate: Date; total: Decimal }
    >();
    for (const receipt of order.receipts) {
      const bill = receipt.bill;
      if (bill && bill.status === "POSTED") {
        billsById.set(bill.id, {
          id: bill.id,
          number: bill.number,
          dueDate: bill.dueDate,
          total: new Decimal(bill.netAmount).plus(bill.taxAmount),
        });
      }
    }
    if (billsById.size === 0) {
      throw new AppError(409, "WRONG_STATUS", "This purchase has no posted bill yet");
    }
    const bills = [...billsById.values()].sort(
      (a, b) =>
        a.dueDate.getTime() - b.dueDate.getTime() || a.number.localeCompare(b.number),
    );
    const settled = await settledAmounts(
      tx,
      companyId,
      bills.map((bill) => bill.id),
    );
    const payAmount = new Decimal(input.amount);
    const payDate = input.date ?? today();
    let left = payAmount;
    const allocations: { billId: string; amount: Decimal }[] = [];
    let totalOpen = new Decimal(0);
    for (const bill of bills) {
      const { paid, returned } = settled(bill.id);
      const open = Decimal.max(bill.total.minus(paid).minus(returned), 0);
      totalOpen = totalOpen.plus(open);
      const take = Decimal.min(left, open);
      if (take.gt(0)) {
        allocations.push({ billId: bill.id, amount: take });
        left = left.minus(take);
      }
    }
    if (totalOpen.lte(0)) {
      throw new AppError(409, "EXCEEDS_DUE", "This purchase is already fully paid", {
        open: "0.00",
      });
    }
    const paid = sum(allocations.map((row) => row.amount));
    const advance = payAmount.minus(paid);

    await tx.supplierPayment.create({
      data: {
        id,
        companyId,
        number: paymentNumber,
        supplierId: order.supplierId,
        date: toDate(payDate),
        amount: moneyText(payAmount),
        method: input.method,
        accountId: input.accountId,
        reference: input.reference ?? null,
        note: input.note ?? `Purchase ${order.number}`,
        status: "POSTED",
        createdBy: userId,
      },
    });
    await tx.supplierAllocation.createMany({
      data: allocations.map((row) => ({
        companyId,
        paymentId: id,
        billId: row.billId,
        amount: moneyText(row.amount),
      })),
    });
    await postJournal(tx, auth, {
      date: payDate,
      sourceType: "supplierPayment",
      sourceId: id,
      sourceNumber: paymentNumber,
      event: "post",
      description: input.reference ?? `Purchase ${order.number}`,
      lines: [
        { account: "payables", debit: paid, supplierId: order.supplierId },
        { account: "supplierAdvances", debit: advance, supplierId: order.supplierId },
        { accountId: input.accountId, credit: payAmount },
      ],
    });
    return {
      order: order.number,
      amount: moneyText(payAmount),
      paid: moneyText(paid),
      advance: moneyText(advance),
    };
  });
}

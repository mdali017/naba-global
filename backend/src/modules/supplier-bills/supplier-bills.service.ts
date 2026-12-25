import type { Prisma } from "../../generated/prisma/client.js";
import { fromDate, toDate, today } from "../../lib/dates.js";
import { AppError } from "../../lib/errors.js";
import { Decimal, moneyText, sum } from "../../lib/money.js";
import { pageMeta, toSkipTake } from "../../lib/pagination.js";
import { type Db, isUniqueViolation, prisma } from "../../lib/prisma.js";
import { auditChange, type RequestMeta } from "../../services/audit.service.js";
import { createOnce, documentNotFound, lockDocument } from "../../services/document.service.js";
import { postJournal, reverseSource } from "../../services/ledger.service.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { returnedValues } from "../goods-receipts/goods-receipts.service.js";
import { lockSupplier } from "../suppliers/suppliers.repository.js";
import { findOpenItems, settledAmounts } from "./open-items.js";
import type { BillInput, ListBillsQuery, NewBillInput } from "./supplier-bills.schema.js";

const kind = "supplierBill";
const invoiceTaken = () =>
  new AppError(409, "INVOICE_TAKEN", "This invoice of the supplier was already entered");

const listFields = {
  id: true,
  number: true,
  invoiceNumber: true,
  date: true,
  dueDate: true,
  netAmount: true,
  taxAmount: true,
  status: true,
  supplier: { select: { id: true, code: true, name: true } },
} satisfies Prisma.SupplierBillSelect;

type Row = Prisma.SupplierBillGetPayload<{ select: typeof listFields }>;

const present = (row: Row, settled: Awaited<ReturnType<typeof settledAmounts>>) => {
  const { id, date, dueDate, netAmount, taxAmount, status, ...rest } = row;
  const total = new Decimal(netAmount).plus(taxAmount);
  const { paid, returned } = settled(id);
  const open = status === "POSTED" ? total.minus(paid).minus(returned) : new Decimal(0);
  return {
    ...rest,
    id,
    status,
    date: fromDate(date),
    dueDate: fromDate(dueDate),
    netAmount: moneyText(netAmount),
    taxAmount: moneyText(taxAmount),
    total: moneyText(total),
    paid: moneyText(paid),
    returned: moneyText(returned),
    open: moneyText(open),
    overdue: open.gt(0) && fromDate(dueDate) < today(),
  };
};

export async function listBills({ companyId }: AuthContext, query: ListBillsQuery) {
  const { search, status, supplierId, overdue, from, to, sort, order } = query;
  const contains = { contains: search, mode: "insensitive" } as const;
  const where: Prisma.SupplierBillWhereInput = {
    companyId,
    supplierId,
    status: overdue ? "POSTED" : status,
    dueDate: overdue ? { lt: toDate(today()) } : undefined,
    date: { gte: from && toDate(from), lte: to && toDate(to) },
    OR: search
      ? [
          { number: contains },
          { invoiceNumber: contains },
          { supplier: { name: contains } },
        ]
      : undefined,
  };
  const [rows, total] = await Promise.all([
    prisma.supplierBill.findMany({
      where,
      select: listFields,
      orderBy: [{ [sort]: order }, { number: order }],
      ...toSkipTake(query),
    }),
    prisma.supplierBill.count({ where }),
  ]);
  const settled = await settledAmounts(
    prisma,
    companyId,
    rows.map((row) => row.id),
  );
  return { data: rows.map((row) => present(row, settled)), meta: pageMeta(query, total) };
}

/** What the receipts on a bill are worth: their goods, less what went back before the bill. */
async function receiptsValue(db: Db, companyId: string, receiptIds: string[]) {
  const { _sum } = await db.goodsReceiptLine.aggregate({
    where: { companyId, receiptId: { in: receiptIds } },
    _sum: { value: true },
  });
  const returned = await returnedValues(db, companyId, receiptIds);
  return new Decimal(_sum.value ?? 0).minus(sum([...returned.values()]));
}

export async function getBill({ companyId }: AuthContext, id: string) {
  const row = await prisma.supplierBill.findFirst({
    where: { companyId, id },
    select: {
      ...listFields,
      note: true,
      receipts: {
        select: {
          id: true,
          number: true,
          date: true,
          challanNumber: true,
          order: { select: { id: true, number: true } },
          lines: { select: { value: true } },
        },
        orderBy: { number: "asc" },
      },
      allocations: {
        where: { payment: { status: "POSTED" } },
        select: {
          id: true,
          amount: true,
          payment: { select: { id: true, number: true, date: true, method: true } },
        },
        // What was settled at the same moment stays in the order in which it was settled.
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      },
    },
  });
  if (!row) throw documentNotFound();
  const { note, receipts, allocations, ...bill } = row;
  const ids = receipts.map((receipt) => receipt.id);
  const returned = await returnedValues(prisma, companyId, ids);
  return {
    ...present(bill, await settledAmounts(prisma, companyId, [id])),
    note,
    receiptsValue: moneyText(await receiptsValue(prisma, companyId, ids)),
    receipts: receipts.map(({ lines, date, ...receipt }) => {
      const value = sum(lines.map((line) => line.value));
      return {
        ...receipt,
        date: fromDate(date),
        value: moneyText(value),
        openValue: moneyText(value.minus(returned.get(receipt.id) ?? 0)),
      };
    }),
    payments: allocations.map(({ id: key, amount, payment }) => ({
      ...payment,
      key,
      date: fromDate(payment.date),
      amount: moneyText(amount),
    })),
  };
}

export async function getOpenItems({ companyId }: AuthContext, supplierId: string) {
  const items = await findOpenItems(prisma, companyId, supplierId);
  return items.map((item) => ({
    ...item,
    total: moneyText(item.total),
    open: moneyText(item.open),
  }));
}

/**
 * Locks the supplier, then the bill. Payments and returns lock the supplier first as well, so a
 * bill cannot be paid, returned and reversed at the same moment.
 */
async function lockBill(db: Db, companyId: string, id: string, allowed: string) {
  const bill = await db.supplierBill.findFirst({
    where: { companyId, id },
    select: { supplierId: true },
  });
  if (!bill) throw documentNotFound();
  await lockSupplier(db, companyId, bill.supplierId);
  return lockDocument(db, kind, companyId, id, allowed);
}

/** Puts the receipts on this bill, after checking that they may be there. */
async function claimReceipts(db: Db, companyId: string, billId: string, input: BillInput) {
  const { supplierId, receiptIds } = input;
  const supplier = await db.supplier.findFirst({
    where: { companyId, id: supplierId },
    select: { name: true },
  });
  if (!supplier) throw new AppError(422, "VALIDATION_FAILED", "Unknown supplier");
  await db.goodsReceipt.updateMany({ where: { companyId, billId }, data: { billId: null } });
  const { count } = await db.goodsReceipt.updateMany({
    where: {
      companyId,
      id: { in: receiptIds },
      status: "POSTED",
      billId: null,
      order: { supplierId },
    },
    data: { billId },
  });
  if (count !== receiptIds.length) {
    throw new AppError(409, "HAS_BILL", "A receipt is on another bill, or not of this supplier");
  }
  return supplier.name;
}

const toHeader = (input: BillInput) => {
  const { supplierId, invoiceNumber, date, dueDate, netAmount, taxAmount, note } = input;
  return {
    supplierId,
    invoiceNumber,
    date: toDate(date),
    dueDate: toDate(dueDate),
    netAmount,
    taxAmount,
    note,
  };
};

const summary = (supplier: string, input: BillInput) => ({
  supplier,
  invoiceNumber: input.invoiceNumber,
  date: input.date,
  total: moneyText(new Decimal(input.netAmount).plus(input.taxAmount)),
});

export async function createBill(
  auth: AuthContext,
  { id, ...input }: NewBillInput,
  meta: RequestMeta,
) {
  const { companyId, userId } = auth;
  try {
    return await createOnce(kind, auth, meta, id, async (tx, number) => {
      await lockSupplier(tx, companyId, input.supplierId);
      await tx.supplierBill.create({
        data: { id, companyId, number, createdBy: userId, ...toHeader(input) },
      });
      return summary(await claimReceipts(tx, companyId, id, input), input);
    });
  } catch (error) {
    throw isUniqueViolation(error) ? invoiceTaken() : error;
  }
}

export async function updateBill(
  auth: AuthContext,
  id: string,
  input: BillInput,
  meta: RequestMeta,
) {
  const { companyId } = auth;
  try {
    await prisma.$transaction(async (tx) => {
      const { number } = await lockBill(tx, companyId, id, "DRAFT");
      await tx.supplierBill.update({
        where: { companyId_id: { companyId, id } },
        data: toHeader(input),
      });
      const supplier = await claimReceipts(tx, companyId, id, input);
      await auditChange(tx, auth, meta, {
        action: `${kind}.update`,
        targetType: kind,
        targetId: id,
        after: { name: number, ...summary(supplier, input) },
      });
    });
  } catch (error) {
    throw isUniqueViolation(error) ? invoiceTaken() : error;
  }
}

/** Lets go of the receipts, so they can go on another bill. */
async function release(db: Db, companyId: string, id: string, status: "CANCELLED" | "REVERSED") {
  await db.goodsReceipt.updateMany({ where: { companyId, billId: id }, data: { billId: null } });
  await db.supplierBill.update({ where: { companyId_id: { companyId, id } }, data: { status } });
}

export async function cancelBill(auth: AuthContext, id: string, meta: RequestMeta) {
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    const { number } = await lockBill(tx, companyId, id, "DRAFT");
    await release(tx, companyId, id, "CANCELLED");
    await auditChange(tx, auth, meta, {
      action: `${kind}.cancel`,
      targetType: kind,
      targetId: id,
      after: { name: number },
    });
  });
}

/**
 * Debit "received, not invoiced" with what the receipts were worth, and input VAT. Credit the
 * supplier with what they charge. A different price is an expense or a gain. Stock does not change.
 */
export async function postBill(auth: AuthContext, id: string, meta: RequestMeta) {
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    const { number } = await lockBill(tx, companyId, id, "DRAFT");
    const bill = await tx.supplierBill.findUniqueOrThrow({
      where: { companyId_id: { companyId, id } },
      select: {
        supplierId: true,
        invoiceNumber: true,
        date: true,
        netAmount: true,
        taxAmount: true,
        receipts: { select: { id: true } },
      },
    });
    // Nobody may return goods of these receipts until the bill is posted.
    await tx.$queryRaw`
      SELECT id FROM erp.goods_receipts
      WHERE company_id = ${companyId}::uuid AND bill_id = ${id}::uuid ORDER BY id FOR UPDATE`;
    const goods = await receiptsValue(
      tx,
      companyId,
      bill.receipts.map((receipt) => receipt.id),
    );
    const difference = new Decimal(bill.netAmount).minus(goods);
    const total = new Decimal(bill.netAmount).plus(bill.taxAmount);
    const date = fromDate(bill.date);
    if (!total.isZero() || !goods.isZero()) {
      await postJournal(tx, auth, {
        date,
        sourceType: kind,
        sourceId: id,
        sourceNumber: number,
        event: "post",
        description: bill.invoiceNumber,
        lines: [
          { account: "receivedNotInvoiced", debit: goods },
          { account: "inputTax", debit: bill.taxAmount },
          difference.isNegative()
            ? { account: "purchaseDifferences", credit: difference.abs() }
            : { account: "purchaseDifferences", debit: difference },
          { account: "payables", credit: total, supplierId: bill.supplierId },
        ],
      });
    }
    await tx.supplierBill.update({
      where: { companyId_id: { companyId, id } },
      data: { status: "POSTED" },
    });
    await auditChange(tx, auth, meta, {
      action: `${kind}.post`,
      targetType: kind,
      targetId: id,
      after: { name: number, total: moneyText(total) },
    });
  });
}

export async function reverseBill(
  auth: AuthContext,
  id: string,
  reason: string,
  meta: RequestMeta,
) {
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    const { number } = await lockBill(tx, companyId, id, "POSTED");
    const { paid, returned } = (await settledAmounts(tx, companyId, [id]))(id);
    if (!paid.isZero()) throw new AppError(409, "HAS_PAYMENTS", "This bill was paid, at least partly");
    if (!returned.isZero()) {
      throw new AppError(409, "DEPENDS_ON_LATER", "Goods of this bill were returned");
    }
    await reverseSource(tx, auth, { sourceType: kind, sourceId: id }, { date: today(), reason });
    await release(tx, companyId, id, "REVERSED");
    await auditChange(tx, auth, meta, {
      action: `${kind}.reverse`,
      targetType: kind,
      targetId: id,
      before: { name: number },
      reason,
    });
  });
}

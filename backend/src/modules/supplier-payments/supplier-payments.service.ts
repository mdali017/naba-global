import type { Prisma } from "../../generated/prisma/client.js";
import { fromDate, toDate, today } from "../../lib/dates.js";
import { AppError } from "../../lib/errors.js";
import { Decimal, moneyText, sum } from "../../lib/money.js";
import { pageMeta, toSkipTake } from "../../lib/pagination.js";
import { type Db, prisma } from "../../lib/prisma.js";
import { auditChange, type RequestMeta } from "../../services/audit.service.js";
import { createOnce, documentNotFound, lockDocument } from "../../services/document.service.js";
import { postJournal, reverseSource } from "../../services/ledger.service.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { findOpenItems } from "../supplier-bills/open-items.js";
import { lockSupplier } from "../suppliers/suppliers.repository.js";
import type {
  AllocateInput,
  ListPaymentsQuery,
  NewPaymentInput,
  PaymentInput,
} from "./supplier-payments.schema.js";

const kind = "supplierPayment";

const listFields = {
  id: true,
  number: true,
  date: true,
  amount: true,
  method: true,
  reference: true,
  status: true,
  supplier: { select: { id: true, code: true, name: true } },
  account: { select: { id: true, name: true } },
  allocations: { select: { amount: true } },
} satisfies Prisma.SupplierPaymentSelect;

const allocated = (rows: { amount: Prisma.Decimal }[]) => sum(rows.map((row) => row.amount));

export async function listPayments({ companyId }: AuthContext, query: ListPaymentsQuery) {
  const { search, status, supplierId, method, from, to, sort, order } = query;
  const contains = { contains: search, mode: "insensitive" } as const;
  const where: Prisma.SupplierPaymentWhereInput = {
    companyId,
    status,
    supplierId,
    method,
    date: { gte: from && toDate(from), lte: to && toDate(to) },
    OR: search
      ? [{ number: contains }, { reference: contains }, { supplier: { name: contains } }]
      : undefined,
  };
  const [rows, total] = await Promise.all([
    prisma.supplierPayment.findMany({
      where,
      select: listFields,
      orderBy: [{ [sort]: order }, { number: order }],
      ...toSkipTake(query),
    }),
    prisma.supplierPayment.count({ where }),
  ]);
  const data = rows.map(({ allocations, amount, date, ...row }) => ({
    ...row,
    date: fromDate(date),
    amount: moneyText(amount),
    advance: moneyText(new Decimal(amount).minus(allocated(allocations))),
  }));
  return { data, meta: pageMeta(query, total) };
}

export async function getPayment({ companyId }: AuthContext, id: string) {
  const row = await prisma.supplierPayment.findFirst({
    where: { companyId, id },
    select: {
      ...listFields,
      note: true,
      allocations: {
        select: {
          id: true,
          amount: true,
          bill: { select: { id: true, number: true, invoiceNumber: true } },
        },
        orderBy: { createdAt: "asc" },
      },
    },
  });
  if (!row) throw documentNotFound();
  const { allocations, amount, date, ...payment } = row;
  return {
    ...payment,
    date: fromDate(date),
    amount: moneyText(amount),
    advance: moneyText(new Decimal(amount).minus(allocated(allocations))),
    allocations: allocations.map((entry) => ({ ...entry, amount: moneyText(entry.amount) })),
  };
}

async function check(db: Db, companyId: string, input: PaymentInput) {
  const supplier = await db.supplier.findFirst({
    where: { companyId, id: input.supplierId },
    select: { name: true },
  });
  const account = await db.account.findFirst({
    where: { companyId, id: input.accountId, isActive: true, moneyKind: { not: null } },
    select: { moneyKind: true },
  });
  if (!supplier || !account) throw new AppError(422, "VALIDATION_FAILED", "Unknown supplier or account");
  const fits = { CASH: "CASH", BANK: "BANK", CHEQUE: "BANK", MOBILE: "MOBILE" } as const;
  if (fits[input.method] !== account.moneyKind) {
    throw new AppError(422, "VALIDATION_FAILED", "This account does not fit the payment method");
  }
  return supplier.name;
}

const toHeader = ({ date, ...input }: PaymentInput) => ({ ...input, date: toDate(date) });
const summary = (supplier: string, { date, amount, method }: PaymentInput) => ({
  supplier,
  date,
  amount: moneyText(amount),
  method,
});

export function createPayment(
  auth: AuthContext,
  { id, ...input }: NewPaymentInput,
  meta: RequestMeta,
) {
  const { companyId, userId } = auth;
  return createOnce(kind, auth, meta, id, async (tx, number) => {
    const supplier = await check(tx, companyId, input);
    await tx.supplierPayment.create({
      data: { id, companyId, number, createdBy: userId, ...toHeader(input) },
    });
    return summary(supplier, input);
  });
}

export async function updatePayment(
  auth: AuthContext,
  id: string,
  input: PaymentInput,
  meta: RequestMeta,
) {
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    const { number } = await lockDocument(tx, kind, companyId, id, "DRAFT");
    const supplier = await check(tx, companyId, input);
    await tx.supplierPayment.update({
      where: { companyId_id: { companyId, id } },
      data: toHeader(input),
    });
    await auditChange(tx, auth, meta, {
      action: `${kind}.update`,
      targetType: kind,
      targetId: id,
      after: { name: number, ...summary(supplier, input) },
    });
  });
}

export async function cancelPayment(auth: AuthContext, id: string, meta: RequestMeta) {
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    const { number } = await lockDocument(tx, kind, companyId, id, "DRAFT");
    await tx.supplierPayment.update({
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

/** Locks the supplier first, so two payments cannot pay the same bill at the same moment. */
async function lockPayment(db: Db, companyId: string, id: string, allowed: string) {
  const payment = await db.supplierPayment.findFirst({
    where: { companyId, id },
    select: { supplierId: true },
  });
  if (!payment) throw documentNotFound();
  await lockSupplier(db, companyId, payment.supplierId);
  const { number } = await lockDocument(db, kind, companyId, id, allowed);
  return { ...payment, number };
}

/** Shares an amount out over what is open, and saves which bill gets how much. */
async function allocate(
  db: Db,
  companyId: string,
  payment: { id: string; supplierId: string; available: Decimal },
  { allocations }: AllocateInput,
) {
  const open = await findOpenItems(db, companyId, payment.supplierId);
  const rows: { billId: string | null; amount: Decimal }[] = [];
  if (allocations) {
    for (const { billId, amount } of allocations) {
      const item = open.find((entry) => entry.billId === billId);
      if (!item || item.open.lt(amount)) {
        throw new AppError(409, "EXCEEDS_DUE", "More than is still open", {
          billId,
          open: moneyText(item?.open ?? 0),
        });
      }
      rows.push({ billId, amount: new Decimal(amount) });
    }
  } else {
    let left = payment.available;
    for (const item of open) {
      const amount = Decimal.min(left, item.open);
      if (amount.lte(0)) break;
      rows.push({ billId: item.billId, amount });
      left = left.minus(amount);
    }
  }
  const total = sum(rows.map((row) => row.amount));
  if (total.gt(payment.available)) {
    throw new AppError(409, "EXCEEDS_DUE", "More than the payment", {
      open: moneyText(payment.available),
    });
  }
  await db.supplierAllocation.createMany({
    data: rows.map((row) => ({
      companyId,
      paymentId: payment.id,
      billId: row.billId,
      amount: moneyText(row.amount),
    })),
  });
  return total;
}

/** Debit the supplier, credit the cash box or bank. What pays no bill is an advance. */
export async function postPayment(
  auth: AuthContext,
  id: string,
  meta: RequestMeta,
  input: AllocateInput,
) {
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    const { supplierId, number } = await lockPayment(tx, companyId, id, "DRAFT");
    const { amount, accountId, date, reference } = await tx.supplierPayment.findUniqueOrThrow({
      where: { companyId_id: { companyId, id } },
      select: { amount: true, accountId: true, date: true, reference: true },
    });
    const available = new Decimal(amount);
    const paid = await allocate(tx, companyId, { id, supplierId, available }, input);
    await postJournal(tx, auth, {
      date: fromDate(date),
      sourceType: kind,
      sourceId: id,
      sourceNumber: number,
      event: "post",
      description: reference ?? undefined,
      lines: [
        { account: "payables", debit: paid, supplierId },
        { account: "supplierAdvances", debit: available.minus(paid), supplierId },
        { accountId, credit: available },
      ],
    });
    await tx.supplierPayment.update({
      where: { companyId_id: { companyId, id } },
      data: { status: "POSTED" },
    });
    await auditChange(tx, auth, meta, {
      action: `${kind}.post`,
      targetType: kind,
      targetId: id,
      after: {
        name: number,
        amount: moneyText(available),
        advance: moneyText(available.minus(paid)),
      },
    });
  });
}

/** Uses the advance of a posted payment for bills that came later. */
export async function useAdvance(
  auth: AuthContext,
  id: string,
  meta: RequestMeta,
  input: AllocateInput,
) {
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    const { supplierId, number } = await lockPayment(tx, companyId, id, "POSTED");
    const { amount, allocations } = await tx.supplierPayment.findUniqueOrThrow({
      where: { companyId_id: { companyId, id } },
      select: { amount: true, allocations: { select: { amount: true } } },
    });
    const available = new Decimal(amount).minus(allocated(allocations));
    const used = await allocate(tx, companyId, { id, supplierId, available }, input);
    if (used.isZero()) throw new AppError(409, "EXCEEDS_DUE", "Nothing is open", { open: "0.00" });
    const earlier = await tx.journalEntry.count({
      where: { companyId, sourceType: kind, sourceId: id, event: { startsWith: "advance:" } },
    });
    await postJournal(tx, auth, {
      date: today(),
      sourceType: kind,
      sourceId: id,
      sourceNumber: number,
      event: `advance:${earlier + 1}`,
      lines: [
        { account: "payables", debit: used, supplierId },
        { account: "supplierAdvances", credit: used, supplierId },
      ],
    });
    await auditChange(tx, auth, meta, {
      action: `${kind}.advance`,
      targetType: kind,
      targetId: id,
      after: { name: number, amount: moneyText(used) },
    });
  });
}

/** The bills it paid are open again. */
export async function reversePayment(
  auth: AuthContext,
  id: string,
  reason: string,
  meta: RequestMeta,
) {
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    const { number } = await lockPayment(tx, companyId, id, "POSTED");
    await reverseSource(tx, auth, { sourceType: kind, sourceId: id }, { date: today(), reason });
    await tx.supplierPayment.update({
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

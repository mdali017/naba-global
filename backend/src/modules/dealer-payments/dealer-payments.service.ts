import type { Prisma } from "../../generated/prisma/client.js";
import type { CollectionStatus } from "../../generated/prisma/enums.js";
import { fromDate, today, toDate } from "../../lib/dates.js";
import { AppError } from "../../lib/errors.js";
import { Decimal, moneyText, sum } from "../../lib/money.js";
import { pageMeta, toSkipTake } from "../../lib/pagination.js";
import { type Db, prisma } from "../../lib/prisma.js";
import { auditChange, type RequestMeta } from "../../services/audit.service.js";
import {
  creditLines,
  reverseCredit,
  useCredit,
  type WantedAllocation,
} from "../../services/dealer-credit.service.js";
import { createOnce, documentNotFound, lockDocument } from "../../services/document.service.js";
import { postJournal } from "../../services/ledger.service.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { dealerScope, lockDealer } from "../dealers/dealers.repository.js";
import { assertMoneyAccount } from "../money-accounts/check-account.js";
import type {
  ClearInput,
  ListPaymentsQuery,
  NewPaymentInput,
  PaymentInput,
  PostInput,
} from "./dealer-payments.schema.js";

const kind = "receipt";

const listFields = {
  id: true,
  number: true,
  date: true,
  amount: true,
  method: true,
  reference: true,
  chequeDate: true,
  status: true,
  dealer: { select: { id: true, code: true, name: true } },
  account: { select: { id: true, name: true } },
  collector: { select: { user: { select: { id: true, name: true } } } },
} satisfies Prisma.DealerPaymentSelect;

type Row = Prisma.DealerPaymentGetPayload<{ select: typeof listFields }>;
const present = <T extends Row>({ date, chequeDate, amount, collector, ...row }: T) => ({
  ...row,
  date: fromDate(date),
  chequeDate: chequeDate && fromDate(chequeDate),
  amount: moneyText(amount),
  collector: collector?.user ?? null,
});

export async function listPayments(
  auth: AuthContext,
  query: ListPaymentsQuery,
  page: { skip: number; take: number } = toSkipTake(query),
) {
  const { search, status, method, dealerId, from, to, sort, order } = query;
  const contains = { contains: search, mode: "insensitive" } as const;
  const where: Prisma.DealerPaymentWhereInput = {
    companyId: auth.companyId,
    dealer: dealerScope(auth),
    status,
    method,
    dealerId,
    date: { gte: from && toDate(from), lte: to && toDate(to) },
    OR: search
      ? [{ number: contains }, { reference: contains }, { dealer: { name: contains } }]
      : undefined,
  };
  const [rows, total] = await Promise.all([
    prisma.dealerPayment.findMany({
      where,
      select: listFields,
      orderBy: [{ [sort]: order }, { number: order }],
      ...page,
    }),
    prisma.dealerPayment.count({ where }),
  ]);
  return { data: rows.map(present), meta: pageMeta(query, total) };
}

export async function getPayment(auth: AuthContext, id: string) {
  const { companyId } = auth;
  const row = await prisma.dealerPayment.findFirst({
    where: { companyId, id, dealer: dealerScope(auth) },
    select: { ...listFields, bankName: true, note: true, postedOn: true, createdBy: true },
  });
  if (!row) throw documentNotFound();
  const { createdBy: _by, postedOn, ...payment } = row;
  const used = await prisma.dealerAllocation.findMany({
    where: { companyId, source: "PAYMENT", sourceId: id, voidedAt: null },
    select: { id: true, target: true, targetId: true, amount: true, date: true },
    // What was settled at the same moment stays in the order in which it was settled.
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  const invoices = await prisma.invoice.findMany({
    where: { companyId, id: { in: used.map((entry) => entry.targetId) } },
    select: { id: true, number: true },
  });
  const numbers = new Map(invoices.map((invoice) => [invoice.id, invoice.number]));
  const total = sum(used.map((entry) => entry.amount));
  return {
    ...present(payment),
    postedOn: postedOn && fromDate(postedOn),
    advance: moneyText(row.status === "POSTED" ? new Decimal(row.amount).minus(total) : 0),
    allocations: used.map((entry) => ({
      ...entry,
      number: numbers.get(entry.targetId) ?? null,
      amount: moneyText(entry.amount),
      date: fromDate(entry.date),
    })),
  };
}

async function check(db: Db, auth: AuthContext, input: PaymentInput) {
  const { companyId, userId, assignedOnly } = auth;
  const dealer = await db.dealer.findFirst({
    where: { AND: [dealerScope(auth), { id: input.dealerId }] },
    select: { name: true },
  });
  if (!dealer) throw new AppError(422, "VALIDATION_FAILED", "Unknown dealer");
  await assertMoneyAccount(db, companyId, input);
  // Someone who only sees their own dealers claims what they collected themselves.
  const collectorId = assignedOnly ? userId : input.collectorId;
  if (collectorId) {
    const found = await db.membership.count({ where: { companyId, userId: collectorId } });
    if (found === 0) throw new AppError(422, "VALIDATION_FAILED", "Not a user of this company");
  }
  const { chequeDate, bankName, date, ...rest } = input;
  const isCheque = input.method === "CHEQUE";
  return {
    data: {
      ...rest,
      collectorId,
      date: toDate(date),
      chequeDate: isCheque && chequeDate ? toDate(chequeDate) : null,
      bankName: isCheque ? bankName : null,
    },
    summary: {
      dealer: dealer.name,
      date,
      amount: moneyText(input.amount),
      method: input.method,
      reference: input.reference,
    },
  };
}

export function createPayment(
  auth: AuthContext,
  { id, ...input }: NewPaymentInput,
  meta: RequestMeta,
) {
  const { companyId, userId } = auth;
  return createOnce(kind, auth, meta, id, async (tx, number) => {
    const { data, summary } = await check(tx, auth, input);
    await tx.dealerPayment.create({ data: { ...data, id, companyId, number, createdBy: userId } });
    return summary;
  });
}

/** Locks the dealer first, so two payments cannot settle the same invoice at the same moment. */
async function lockPayment(
  db: Db,
  auth: AuthContext,
  id: string,
  ...allowed: CollectionStatus[]
) {
  const { companyId } = auth;
  const row = await db.dealerPayment.findFirst({
    where: { companyId, id, dealer: dealerScope(auth) },
    select: { dealerId: true },
  });
  if (!row) throw documentNotFound();
  await lockDealer(db, companyId, row.dealerId);
  const locked = await lockDocument(db, kind, companyId, id, ...allowed);
  const { method, date, amount, accountId, reference } = await db.dealerPayment.findUniqueOrThrow({
    where: { companyId_id: { companyId, id } },
    select: { method: true, date: true, amount: true, accountId: true, reference: true },
  });
  return {
    ...row,
    ...locked,
    method,
    date: fromDate(date),
    amount: new Decimal(amount),
    accountId,
    reference,
  };
}

export async function updatePayment(
  auth: AuthContext,
  id: string,
  input: PaymentInput,
  meta: RequestMeta,
) {
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    const { number } = await lockPayment(tx, auth, id, "CLAIMED");
    const { data, summary } = await check(tx, auth, input);
    await tx.dealerPayment.update({ where: { companyId_id: { companyId, id } }, data });
    await auditChange(tx, auth, meta, {
      action: `${kind}.update`,
      targetType: kind,
      targetId: id,
      after: { name: number, ...summary },
    });
  });
}

async function setStatus(
  db: Db,
  auth: AuthContext,
  meta: RequestMeta,
  payment: { id: string; number: string; status: string },
  change: { step: string; to: CollectionStatus; reason?: string; postedOn?: string; after?: object },
) {
  const { companyId } = auth;
  const { id, number, status } = payment;
  const { step, to, reason, postedOn, after } = change;
  await db.dealerPayment.update({
    where: { companyId_id: { companyId, id } },
    data: { status: to, ...(postedOn && { postedOn: toDate(postedOn) }) },
  });
  await auditChange(db, auth, meta, {
    action: `${kind}.${step}`,
    targetType: kind,
    targetId: id,
    before: { name: number, status },
    after: { name: number, status: to, ...after },
    reason,
  });
}

type Locked = Awaited<ReturnType<typeof lockPayment>>;

/** Debit the cash box or bank, credit the dealer. What pays no invoice is an advance. */
async function receive(
  db: Db,
  auth: AuthContext,
  id: string,
  payment: Locked,
  date: string,
  wanted?: WantedAllocation[],
) {
  const { dealerId, number, amount, accountId, reference } = payment;
  const used = await useCredit(
    db,
    auth,
    { source: "PAYMENT", sourceId: id, dealerId, available: amount, date },
    wanted,
  );
  await postJournal(db, auth, {
    date,
    sourceType: kind,
    sourceId: id,
    sourceNumber: number,
    event: "post",
    description: reference ?? undefined,
    lines: [{ accountId, debit: amount }, ...creditLines(dealerId, amount, used)],
  });
  return { amount: moneyText(amount), advance: moneyText(amount.minus(used)) };
}

/** Accounts has checked the claim. A cheque only counts once the bank has paid it. */
export async function postPayment(
  auth: AuthContext,
  id: string,
  meta: RequestMeta,
  { allocations }: PostInput,
) {
  await prisma.$transaction(async (tx) => {
    const payment = await lockPayment(tx, auth, id, "CLAIMED");
    if (payment.method === "CHEQUE") {
      await setStatus(tx, auth, meta, { id, ...payment }, { step: "accept", to: "PENDING_CLEARANCE" });
      return;
    }
    const after = await receive(tx, auth, id, payment, payment.date, allocations);
    await setStatus(tx, auth, meta, { id, ...payment }, {
      step: "post",
      to: "POSTED",
      postedOn: payment.date,
      after,
    });
  });
}

export async function clearCheque(
  auth: AuthContext,
  id: string,
  meta: RequestMeta,
  { date, allocations }: ClearInput,
) {
  await prisma.$transaction(async (tx) => {
    const payment = await lockPayment(tx, auth, id, "PENDING_CLEARANCE");
    if (date < payment.date) {
      throw new AppError(422, "VALIDATION_FAILED", "Before the day of the payment");
    }
    const after = await receive(tx, auth, id, payment, date, allocations);
    await setStatus(tx, auth, meta, { id, ...payment }, {
      step: "clear",
      to: "POSTED",
      postedOn: date,
      after,
    });
  });
}

/** Undoes a payment that already counted. The invoices it settled are open again. */
async function takeBack(db: Db, auth: AuthContext, id: string, reason: string) {
  await reverseCredit(db, auth, { source: "PAYMENT", sourceId: id }, { date: today(), reason });
}

/** The bank did not pay the cheque. When it was already cleared, the payment is undone. */
export async function bounceCheque(
  auth: AuthContext,
  id: string,
  reason: string,
  meta: RequestMeta,
) {
  await prisma.$transaction(async (tx) => {
    const payment = await lockPayment(tx, auth, id, "PENDING_CLEARANCE", "POSTED");
    if (payment.method !== "CHEQUE") {
      throw new AppError(409, "WRONG_STATUS", "Only a cheque can bounce", { status: payment.status });
    }
    if (payment.status === "POSTED") {
      if (!auth.permissions.includes("payments.reverse")) {
        throw new AppError(403, "FORBIDDEN", "Needs permission payments.reverse");
      }
      await takeBack(tx, auth, id, reason);
    }
    await setStatus(tx, auth, meta, { id, ...payment }, { step: "bounce", to: "BOUNCED", reason });
  });
}

export async function reversePayment(
  auth: AuthContext,
  id: string,
  reason: string,
  meta: RequestMeta,
) {
  await prisma.$transaction(async (tx) => {
    const payment = await lockPayment(tx, auth, id, "POSTED");
    await takeBack(tx, auth, id, reason);
    await setStatus(tx, auth, meta, { id, ...payment }, { step: "reverse", to: "REVERSED", reason });
  });
}

export async function rejectPayment(
  auth: AuthContext,
  id: string,
  reason: string,
  meta: RequestMeta,
) {
  await prisma.$transaction(async (tx) => {
    const payment = await lockPayment(tx, auth, id, "CLAIMED");
    await setStatus(tx, auth, meta, { id, ...payment }, { step: "reject", to: "REJECTED", reason });
  });
}

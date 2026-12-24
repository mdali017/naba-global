import type { Prisma } from "../../generated/prisma/client.js";
import { fromDate, today, toDate } from "../../lib/dates.js";
import { AppError } from "../../lib/errors.js";
import { Decimal, moneyText, sum } from "../../lib/money.js";
import { pageMeta, toSkipTake } from "../../lib/pagination.js";
import { type Db, prisma } from "../../lib/prisma.js";
import { auditChange, type RequestMeta } from "../../services/audit.service.js";
import { findCredits } from "../../services/dealer-credit.service.js";
import { createOnce, documentNotFound, lockDocument } from "../../services/document.service.js";
import { postJournal, reverseSource } from "../../services/ledger.service.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { dealerScope, lockDealer } from "../dealers/dealers.repository.js";
import { assertMoneyAccount } from "../money-accounts/check-account.js";
import type { ListRefundsQuery, NewRefundInput, RefundInput } from "./dealer-refunds.schema.js";

const kind = "dealerRefund";

const fields = {
  id: true,
  number: true,
  date: true,
  amount: true,
  method: true,
  reference: true,
  reason: true,
  status: true,
  dealer: { select: { id: true, code: true, name: true } },
  account: { select: { id: true, name: true } },
} satisfies Prisma.DealerRefundSelect;

const present = (row: Prisma.DealerRefundGetPayload<{ select: typeof fields }>) => ({
  ...row,
  date: fromDate(row.date),
  amount: moneyText(row.amount),
});

export async function listRefunds(auth: AuthContext, query: ListRefundsQuery) {
  const { search, status, dealerId, sort, order } = query;
  const contains = { contains: search, mode: "insensitive" } as const;
  const where: Prisma.DealerRefundWhereInput = {
    companyId: auth.companyId,
    dealer: dealerScope(auth),
    status,
    dealerId,
    OR: search
      ? [{ number: contains }, { reference: contains }, { dealer: { name: contains } }]
      : undefined,
  };
  const [rows, total] = await Promise.all([
    prisma.dealerRefund.findMany({
      where,
      select: fields,
      orderBy: [{ [sort]: order }, { number: order }],
      ...toSkipTake(query),
    }),
    prisma.dealerRefund.count({ where }),
  ]);
  return { data: rows.map(present), meta: pageMeta(query, total) };
}

export async function getRefund(auth: AuthContext, id: string) {
  const row = await prisma.dealerRefund.findFirst({
    where: { companyId: auth.companyId, id, dealer: dealerScope(auth) },
    select: fields,
  });
  if (!row) throw documentNotFound();
  return present(row);
}

async function check(db: Db, auth: AuthContext, input: RefundInput) {
  const dealer = await db.dealer.findFirst({
    where: { AND: [dealerScope(auth), { id: input.dealerId }] },
    select: { name: true },
  });
  if (!dealer) throw new AppError(422, "VALIDATION_FAILED", "Unknown dealer");
  await assertMoneyAccount(db, auth.companyId, input);
  return {
    dealer: dealer.name,
    date: input.date,
    amount: moneyText(input.amount),
    method: input.method,
    reason: input.reason,
  };
}

export function createRefund(
  auth: AuthContext,
  { id, ...input }: NewRefundInput,
  meta: RequestMeta,
) {
  const { companyId, userId } = auth;
  return createOnce(kind, auth, meta, id, async (tx, number) => {
    const summary = await check(tx, auth, input);
    await tx.dealerRefund.create({
      data: { ...input, id, companyId, number, date: toDate(input.date), createdBy: userId },
    });
    return summary;
  });
}

async function lockRefund(db: Db, auth: AuthContext, id: string, allowed: string) {
  const { companyId } = auth;
  const row = await db.dealerRefund.findFirst({
    where: { companyId, id, dealer: dealerScope(auth) },
    select: { dealerId: true },
  });
  if (!row) throw documentNotFound();
  await lockDealer(db, companyId, row.dealerId);
  return { ...row, ...(await lockDocument(db, kind, companyId, id, allowed)) };
}

export async function updateRefund(
  auth: AuthContext,
  id: string,
  input: RefundInput,
  meta: RequestMeta,
) {
  await prisma.$transaction(async (tx) => {
    const { number } = await lockRefund(tx, auth, id, "DRAFT");
    const summary = await check(tx, auth, input);
    await tx.dealerRefund.update({
      where: { companyId_id: { companyId: auth.companyId, id } },
      data: { ...input, date: toDate(input.date) },
    });
    await auditChange(tx, auth, meta, {
      action: `${kind}.update`,
      targetType: kind,
      targetId: id,
      after: { name: number, ...summary },
    });
  });
}

export async function cancelRefund(auth: AuthContext, id: string, meta: RequestMeta) {
  await prisma.$transaction(async (tx) => {
    const { number } = await lockRefund(tx, auth, id, "DRAFT");
    await tx.dealerRefund.update({
      where: { companyId_id: { companyId: auth.companyId, id } },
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

/** Gives back what the dealer has with us, the oldest first. Never more than that. */
export async function postRefund(auth: AuthContext, id: string, meta: RequestMeta) {
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    const { number, dealerId } = await lockRefund(tx, auth, id, "DRAFT");
    const refund = await tx.dealerRefund.findUniqueOrThrow({
      where: { companyId_id: { companyId, id } },
    });
    const amount = new Decimal(refund.amount);
    const credits = await findCredits(tx, companyId, dealerId);
    const available = sum(credits.map((credit) => credit.open));
    if (amount.gt(available)) {
      throw new AppError(409, "EXCEEDS_ADVANCE", "More than the dealer has with us", {
        available: moneyText(available),
      });
    }
    let left = amount;
    const rows = [];
    for (const { source, sourceId, open } of credits) {
      const part = Decimal.min(left, open);
      if (part.lte(0)) break;
      rows.push({
        companyId,
        dealerId,
        source,
        sourceId,
        target: "REFUND" as const,
        targetId: id,
        amount: moneyText(part),
        date: refund.date,
      });
      left = left.minus(part);
    }
    await tx.dealerAllocation.createMany({ data: rows });
    await postJournal(tx, auth, {
      date: fromDate(refund.date),
      sourceType: kind,
      sourceId: id,
      sourceNumber: number,
      event: "post",
      description: refund.reason,
      lines: [
        { account: "dealerAdvances", debit: amount, dealerId },
        { accountId: refund.accountId, credit: amount },
      ],
    });
    await tx.dealerRefund.update({
      where: { companyId_id: { companyId, id } },
      data: { status: "POSTED" },
    });
    await auditChange(tx, auth, meta, {
      action: `${kind}.post`,
      targetType: kind,
      targetId: id,
      after: { name: number, amount: moneyText(amount) },
    });
  });
}

export async function reverseRefund(
  auth: AuthContext,
  id: string,
  reason: string,
  meta: RequestMeta,
) {
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    const { number } = await lockRefund(tx, auth, id, "POSTED");
    await reverseSource(tx, auth, { sourceType: kind, sourceId: id }, { date: today(), reason });
    await tx.dealerAllocation.updateMany({
      where: { companyId, target: "REFUND", targetId: id, voidedAt: null },
      data: { voidedAt: new Date() },
    });
    await tx.dealerRefund.update({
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

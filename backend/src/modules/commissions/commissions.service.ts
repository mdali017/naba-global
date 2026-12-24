import type { Prisma } from "../../generated/prisma/client.js";
import type { CommissionStatus } from "../../generated/prisma/enums.js";
import { fromDate, today, toDate } from "../../lib/dates.js";
import { AppError } from "../../lib/errors.js";
import { Decimal, moneyText } from "../../lib/money.js";
import { pageMeta, toSkipTake } from "../../lib/pagination.js";
import { type Db, prisma } from "../../lib/prisma.js";
import { auditChange, type RequestMeta } from "../../services/audit.service.js";
import {
  applyAdvances,
  creditLines,
  releaseDebt,
  reverseCredit,
  useCredit,
} from "../../services/dealer-credit.service.js";
import { documentNotFound, lockDocument } from "../../services/document.service.js";
import {
  type JournalLineInput,
  postJournal,
  reverseSource,
} from "../../services/ledger.service.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { dealerScope, lockDealer } from "../dealers/dealers.repository.js";
import { assertMoneyAccount } from "../money-accounts/check-account.js";
import type { ListCommissionsQuery, PayCommissionInput } from "./commissions.schema.js";

const kind = "commission";

const fields = {
  id: true,
  number: true,
  sourceLabel: true,
  round: true,
  periodFrom: true,
  periodTo: true,
  basisAmount: true,
  amount: true,
  status: true,
  settledOn: true,
  dealer: { select: { id: true, code: true, name: true } },
  rule: { select: { id: true, name: true, period: true, basis: true, kind: true, value: true } },
  account: { select: { id: true, name: true } },
} satisfies Prisma.CommissionSelect;

const present = (row: Prisma.CommissionGetPayload<{ select: typeof fields }>) => ({
  ...row,
  periodFrom: fromDate(row.periodFrom),
  periodTo: fromDate(row.periodTo),
  settledOn: row.settledOn && fromDate(row.settledOn),
  basisAmount: moneyText(row.basisAmount),
  amount: moneyText(row.amount),
  rule: { ...row.rule, value: moneyText(row.rule.value) },
});

export async function listCommissions(auth: AuthContext, query: ListCommissionsQuery) {
  const { search, status, dealerId, sort, order } = query;
  const contains = { contains: search, mode: "insensitive" } as const;
  const where: Prisma.CommissionWhereInput = {
    companyId: auth.companyId,
    dealer: dealerScope(auth),
    status,
    dealerId,
    OR: search
      ? [{ number: contains }, { sourceLabel: contains }, { dealer: { name: contains } }]
      : undefined,
  };
  const [rows, total] = await Promise.all([
    prisma.commission.findMany({
      where,
      select: fields,
      orderBy: [{ [sort]: order }, { number: order }],
      ...toSkipTake(query),
    }),
    prisma.commission.count({ where }),
  ]);
  return { data: rows.map(present), meta: pageMeta(query, total) };
}

export async function getCommission(auth: AuthContext, id: string) {
  const row = await prisma.commission.findFirst({
    where: { companyId: auth.companyId, id, dealer: dealerScope(auth) },
    select: fields,
  });
  if (!row) throw documentNotFound();
  return present(row);
}

async function lockCommission(
  db: Db,
  auth: AuthContext,
  id: string,
  ...allowed: CommissionStatus[]
) {
  const { companyId } = auth;
  const row = await db.commission.findFirst({
    where: { companyId, id, dealer: dealerScope(auth) },
    select: { dealerId: true, amount: true },
  });
  if (!row) throw documentNotFound();
  await lockDealer(db, companyId, row.dealerId);
  const { number, status } = await lockDocument(db, kind, companyId, id, ...allowed);
  return { id, number, status, dealerId: row.dealerId, amount: new Decimal(row.amount) };
}

type Locked = Awaited<ReturnType<typeof lockCommission>>;

async function setStatus(
  db: Db,
  auth: AuthContext,
  meta: RequestMeta,
  { id, number, status, amount }: Locked,
  step: string,
  data: { status: CommissionStatus; settledOn?: Date; accountId?: string },
  reason?: string,
) {
  await db.commission.update({
    where: { companyId_id: { companyId: auth.companyId, id } },
    data,
  });
  await auditChange(db, auth, meta, {
    action: `${kind}.${step}`,
    targetType: kind,
    targetId: id,
    before: { name: number, status },
    after: { name: number, status: data.status, amount: moneyText(amount) },
    reason,
  });
}

/** A commission can be negative after a return, and then everything is booked the other way round. */
const either = (amount: Decimal, debit: JournalLineInput, credit: JournalLineInput) => {
  const size = amount.abs();
  return amount.isNegative()
    ? [
        { ...credit, debit: size },
        { ...debit, credit: size },
      ]
    : [
        { ...debit, debit: size },
        { ...credit, credit: size },
      ];
};

const post = (
  db: Db,
  auth: AuthContext,
  { id, number }: Locked,
  event: string,
  date: string,
  lines: JournalLineInput[],
) =>
  postJournal(db, auth, { date, sourceType: kind, sourceId: id, sourceNumber: number, event, lines });

export async function reviewCommission(auth: AuthContext, id: string, meta: RequestMeta) {
  await prisma.$transaction(async (tx) => {
    const row = await lockCommission(tx, auth, id, "ACCRUED");
    await setStatus(tx, auth, meta, row, "review", { status: "REVIEWED" });
  });
}

/** From here on it is an expense of the company. */
export async function approveCommission(auth: AuthContext, id: string, meta: RequestMeta) {
  await prisma.$transaction(async (tx) => {
    const row = await lockCommission(tx, auth, id, "REVIEWED");
    const lines = either(
      row.amount,
      { account: "commissions" },
      { account: "commissionsPayable" },
    );
    await post(tx, auth, row, "approve", today(), lines);
    await setStatus(tx, auth, meta, row, "approve", { status: "APPROVED" });
  });
}

/** Takes it off what the dealer owes. A negative one is added to that. */
export async function creditCommission(auth: AuthContext, id: string, meta: RequestMeta) {
  const date = today();
  await prisma.$transaction(async (tx) => {
    const row = await lockCommission(tx, auth, id, "APPROVED");
    const { amount, dealerId } = row;
    await setStatus(tx, auth, meta, row, "credit", {
      status: "CREDITED",
      settledOn: toDate(date),
    });
    if (amount.isNegative()) {
      await post(tx, auth, row, "credit", date, [
        { account: "receivables", debit: amount.abs(), dealerId },
        { account: "commissionsPayable", credit: amount.abs() },
      ]);
      await applyAdvances(tx, auth, dealerId, date);
      return;
    }
    const credit = { source: "COMMISSION", sourceId: id, dealerId, available: amount, date } as const;
    const used = await useCredit(tx, auth, credit);
    await post(tx, auth, row, "credit", date, [
      { account: "commissionsPayable", debit: amount },
      ...creditLines(dealerId, amount, used),
    ]);
  });
}

export async function payCommission(
  auth: AuthContext,
  id: string,
  meta: RequestMeta,
  input: PayCommissionInput,
) {
  await prisma.$transaction(async (tx) => {
    const row = await lockCommission(tx, auth, id, "APPROVED");
    if (row.amount.isNegative()) {
      throw new AppError(409, "WRONG_STATUS", "Nothing to pay", { status: row.status });
    }
    await assertMoneyAccount(tx, auth.companyId, input);
    await post(tx, auth, row, "pay", input.date, [
      { account: "commissionsPayable", debit: row.amount },
      { accountId: input.accountId, credit: row.amount },
    ]);
    await setStatus(tx, auth, meta, row, "pay", {
      status: "PAID",
      settledOn: toDate(input.date),
      accountId: input.accountId,
    });
  });
}

export async function reverseCommission(
  auth: AuthContext,
  id: string,
  reason: string,
  meta: RequestMeta,
) {
  const reversal = { date: today(), reason };
  await prisma.$transaction(async (tx) => {
    const row = await lockCommission(
      tx,
      auth,
      id,
      "ACCRUED",
      "REVIEWED",
      "APPROVED",
      "CREDITED",
      "PAID",
    );
    if (row.status === "CREDITED" && row.amount.gt(0)) {
      await reverseCredit(tx, auth, { source: "COMMISSION", sourceId: id }, reversal);
    } else {
      const debt = { target: "COMMISSION", targetId: id } as const;
      await releaseDebt(tx, auth, row.dealerId, debt, reversal.date);
      await reverseSource(tx, auth, { sourceType: kind, sourceId: id }, reversal);
    }
    await setStatus(tx, auth, meta, row, "reverse", { status: "REVERSED" }, reason);
  });
}

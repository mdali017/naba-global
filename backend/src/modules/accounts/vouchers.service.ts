import type { Prisma } from "../../generated/prisma/client.js";
import { fromDate, today, toDate } from "../../lib/dates.js";
import { AppError } from "../../lib/errors.js";
import { Decimal, moneyText, sum } from "../../lib/money.js";
import { pageMeta, toSkipTake } from "../../lib/pagination.js";
import { type Db, prisma } from "../../lib/prisma.js";
import { auditChange, type RequestMeta } from "../../services/audit.service.js";
import { createOnce, documentNotFound, lockDocument } from "../../services/document.service.js";
import { ensureAccounts, postJournal, reverseSource } from "../../services/ledger.service.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { everydayVouchers, groupOf, voucherRules } from "./account-groups.js";
import type { ListVouchersQuery, NewVoucherInput, VoucherInput } from "./accounts.schema.js";

const kind = "voucher";

const fields = {
  id: true,
  number: true,
  type: true,
  date: true,
  title: true,
  amount: true,
  reference: true,
  status: true,
  lines: {
    select: {
      id: true,
      debit: true,
      credit: true,
      account: { select: { id: true, code: true, name: true, systemKey: true, moneyKind: true } },
    },
    orderBy: { position: "asc" },
  },
} satisfies Prisma.VoucherSelect;

const present = <Row extends Prisma.VoucherGetPayload<{ select: typeof fields }>>({
  date,
  amount,
  lines,
  ...row
}: Row) => ({
  ...row,
  date: fromDate(date),
  amount: moneyText(amount),
  lines: lines.map(({ debit, credit, ...line }) => ({
    ...line,
    debit: moneyText(debit),
    credit: moneyText(credit),
  })),
});

export async function listVouchers({ companyId }: AuthContext, query: ListVouchersQuery) {
  const { search, status, type, accountId, from, to, sort, order } = query;
  const contains = { contains: search, mode: "insensitive" } as const;
  const where: Prisma.VoucherWhereInput = {
    companyId,
    status,
    type,
    date: { gte: from && toDate(from), lte: to && toDate(to) },
    lines: accountId ? { some: { accountId } } : undefined,
    OR: search ? [{ number: contains }, { title: contains }, { reference: contains }] : undefined,
  };
  const [rows, total] = await Promise.all([
    prisma.voucher.findMany({
      where,
      select: fields,
      orderBy: [{ [sort]: order }, { number: order }],
      ...toSkipTake(query),
    }),
    prisma.voucher.count({ where }),
  ]);
  return { data: rows.map(present), meta: pageMeta(query, total) };
}

export async function getVoucher({ companyId }: AuthContext, id: string) {
  const row = await prisma.voucher.findFirst({
    where: { companyId, id },
    select: { ...fields, note: true },
  });
  if (!row) throw documentNotFound();
  return present(row);
}

type Line = { accountId: string; debit: string; credit: string };

/** Turns what was entered into the lines of a journal, and checks every account in it. */
async function toLines(db: Db, companyId: string, input: VoucherInput): Promise<Line[]> {
  await ensureAccounts(db, companyId);
  const accounts = await db.account.findMany({
    where: { companyId, isActive: true },
    select: { id: true, type: true, systemKey: true, moneyKind: true },
  });
  const find = (id: string) => {
    const account = accounts.find((row) => row.id === id);
    if (!account) throw new AppError(422, "VALIDATION_FAILED", "Unknown or inactive account");
    return { id, group: groupOf(account) };
  };
  if (input.type === "JOURNAL") {
    if (input.lines.some((line) => find(line.accountId).group === "control")) {
      throw new AppError(422, "VALIDATION_FAILED", "This account follows from other documents");
    }
    const [debit, credit] = [
      sum(input.lines.map((line) => line.debit)),
      sum(input.lines.map((line) => line.credit)),
    ];
    if (!debit.equals(credit)) {
      throw new AppError(409, "NOT_BALANCED", "Debit and credit differ", {
        difference: moneyText(debit.minus(credit).abs()),
      });
    }
    return input.lines;
  }

  const { money, other, usual } = voucherRules[input.type];
  const ours = find(input.accountId);
  const otherId =
    input.otherAccountId ?? accounts.find((row) => usual && row.systemKey === usual)?.id;
  const against = find(otherId ?? "");
  if (ours.group !== "money" || !other.includes(against.group) || ours.id === against.id) {
    throw new AppError(422, "VALIDATION_FAILED", "These accounts do not fit together");
  }
  const [debit, credit] = money === "in" ? [ours, against] : [against, ours];
  return [
    { accountId: debit.id, debit: input.amount, credit: "0" },
    { accountId: credit.id, debit: "0", credit: input.amount },
  ];
}

const toHeader = ({ type, date, title, reference, note }: VoucherInput, lines: Line[]) => ({
  type,
  date: toDate(date),
  title,
  reference,
  note,
  amount: moneyText(sum(lines.map((line) => line.debit))),
});

const summary = ({ type, date, title }: VoucherInput, lines: Line[]) => ({
  type,
  date,
  title,
  amount: moneyText(sum(lines.map((line) => line.debit))),
});

const rows = (companyId: string, voucherId: string, lines: Line[]) =>
  lines.map((line, position) => ({ ...line, companyId, voucherId, position }));

export function createVoucher(auth: AuthContext, input: NewVoucherInput, meta: RequestMeta) {
  const { companyId, userId } = auth;
  const { id } = input;
  return createOnce(kind, auth, meta, id, async (tx, number) => {
    const lines = await toLines(tx, companyId, input);
    await tx.voucher.create({
      data: { id, companyId, number, createdBy: userId, ...toHeader(input, lines) },
    });
    await tx.voucherLine.createMany({ data: rows(companyId, id, lines) });
    return summary(input, lines);
  });
}

export async function updateVoucher(
  auth: AuthContext,
  id: string,
  input: VoucherInput,
  meta: RequestMeta,
) {
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    const { number } = await lockDocument(tx, kind, companyId, id, "PENDING");
    const lines = await toLines(tx, companyId, input);
    await tx.voucher.update({
      where: { companyId_id: { companyId, id } },
      data: toHeader(input, lines),
    });
    await tx.voucherLine.deleteMany({ where: { companyId, voucherId: id } });
    await tx.voucherLine.createMany({ data: rows(companyId, id, lines) });
    await auditChange(tx, auth, meta, {
      action: `${kind}.update`,
      targetType: kind,
      targetId: id,
      after: { name: number, ...summary(input, lines) },
    });
  });
}

/** Books it. Accounts may do so for everyday money, the rest needs someone who may approve. */
export async function approveVoucher(auth: AuthContext, id: string, meta: RequestMeta) {
  const { companyId, userId, permissions } = auth;
  await prisma.$transaction(async (tx) => {
    const { number } = await lockDocument(tx, kind, companyId, id, "PENDING");
    const voucher = await tx.voucher.findUniqueOrThrow({
      where: { companyId_id: { companyId, id } },
      include: { lines: { orderBy: { position: "asc" } } },
    });
    if (!everydayVouchers.includes(voucher.type) && !permissions.includes("accounts.approve")) {
      throw new AppError(403, "FORBIDDEN", "Needs permission accounts.approve");
    }
    await postJournal(tx, auth, {
      date: fromDate(voucher.date),
      sourceType: kind,
      sourceId: id,
      sourceNumber: number,
      event: "post",
      description: voucher.title,
      lines: voucher.lines.map(({ accountId, debit, credit }) => ({
        accountId,
        debit: new Decimal(debit),
        credit: new Decimal(credit),
      })),
    });
    await tx.voucher.update({
      where: { companyId_id: { companyId, id } },
      data: { status: "POSTED", approvedBy: userId },
    });
    await auditChange(tx, auth, meta, {
      action: `${kind}.approve`,
      targetType: kind,
      targetId: id,
      after: { name: number, title: voucher.title, amount: moneyText(voucher.amount) },
    });
  });
}

/** Turns a waiting voucher down, or undoes a posted one with a new journal. */
export async function endVoucher(
  auth: AuthContext,
  id: string,
  step: "reject" | "reverse",
  reason: string,
  meta: RequestMeta,
) {
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    const from = step === "reject" ? "PENDING" : "POSTED";
    const { number } = await lockDocument(tx, kind, companyId, id, from);
    if (step === "reverse") {
      await reverseSource(tx, auth, { sourceType: kind, sourceId: id }, { date: today(), reason });
    }
    await tx.voucher.update({
      where: { companyId_id: { companyId, id } },
      data: { status: step === "reject" ? "CANCELLED" : "REVERSED" },
    });
    await auditChange(tx, auth, meta, {
      action: `${kind}.${step}`,
      targetType: kind,
      targetId: id,
      before: { name: number },
      reason,
    });
  });
}

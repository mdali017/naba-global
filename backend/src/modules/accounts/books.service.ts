import { Prisma } from "../../generated/prisma/client.js";
import { fromDate, toDate } from "../../lib/dates.js";
import { AppError } from "../../lib/errors.js";
import { Decimal, moneyText, sum } from "../../lib/money.js";
import { pageMeta, toSkipTake } from "../../lib/pagination.js";
import { type Db, prisma } from "../../lib/prisma.js";
import { auditChange, type RequestMeta } from "../../services/audit.service.js";
import { ensureAccounts } from "../../services/ledger.service.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { groupOf, ownAccounts } from "./account-groups.js";
import type { AccountInput, BookQuery, ListJournalsQuery } from "./accounts.schema.js";

/** Every account with what it holds. Income, debts and capital grow on the credit side. */
export async function listAccounts({ companyId }: AuthContext) {
  await ensureAccounts(prisma, companyId);
  const accounts = await prisma.account.findMany({
    where: { companyId },
    select: {
      id: true,
      code: true,
      name: true,
      type: true,
      systemKey: true,
      moneyKind: true,
      isActive: true,
    },
    orderBy: { code: "asc" },
  });
  const sums = new Map(
    (
      await prisma.journalLine.groupBy({
        by: ["accountId"],
        where: { companyId },
        _sum: { debit: true, credit: true },
      })
    ).map((row) => [
      row.accountId,
      new Decimal(row._sum.debit ?? 0).minus(row._sum.credit ?? 0),
    ]),
  );
  return accounts.map((account) => {
    const debit = sums.get(account.id) ?? new Decimal(0);
    const onDebitSide = account.type === "ASSET" || account.type === "EXPENSE";
    const { systemKey, moneyKind: _kind, ...row } = account;
    return {
      ...row,
      systemKey,
      group: groupOf(account),
      balance: moneyText(onDebitSide || debit.isZero() ? debit : debit.negated()),
    };
  });
}

async function nextCode(db: Db, companyId: string, { from, to }: { from: number; to: number }) {
  const last = await db.account.findFirst({
    where: { companyId, code: { gte: String(from), lte: String(to) } },
    select: { code: true },
    orderBy: { code: "desc" },
  });
  const code = last ? Number(last.code) + 1 : from;
  if (code > to) throw new AppError(409, "CONFLICT", "No free account code left");
  return String(code);
}

/** Adds an account such as "Office rent", or renames one the company made itself. */
export async function saveAccount(
  auth: AuthContext,
  id: string | undefined,
  { name, group, isActive }: AccountInput,
  meta: RequestMeta,
) {
  const { companyId } = auth;
  return prisma.$transaction(async (tx) => {
    const same = await tx.account.count({
      where: { companyId, name: { equals: name, mode: "insensitive" }, id: { not: id } },
    });
    if (same > 0) throw new AppError(409, "NAME_TAKEN", "Another account has this name");
    if (id) {
      const before = await tx.account.findFirst({
        where: { companyId, id, systemKey: null, moneyKind: null },
        select: { name: true, isActive: true },
      });
      if (!before) throw new AppError(404, "NOT_FOUND", "Account not found");
      await tx.account.update({
        where: { companyId_id: { companyId, id } },
        data: { name, isActive },
      });
      await auditChange(tx, auth, meta, {
        action: "account.update",
        targetType: "account",
        targetId: id,
        before,
        after: { name, isActive },
      });
      return { id };
    }
    const { type, ...codes } = ownAccounts[group];
    const code = await nextCode(tx, companyId, codes);
    const account = await tx.account.create({ data: { companyId, code, name, type } });
    await auditChange(tx, auth, meta, {
      action: "account.create",
      targetType: "account",
      targetId: account.id,
      after: { name, code },
    });
    return { id: account.id };
  });
}

type BookRow = {
  id: string;
  date: Date;
  sourceType: string;
  sourceId: string;
  number: string;
  sourceNumber: string | null;
  note: string | null;
  isReversal: boolean;
  debit: string;
  credit: string;
  balance: string;
  matched: boolean;
};

/** A cash or bank book: what was there, what came in and went out, and what is left. */
export async function getBook({ companyId }: AuthContext, { accountId, from, to }: BookQuery) {
  const account = await prisma.account.findFirst({
    where: { companyId, id: accountId, moneyKind: { not: null } },
    select: { id: true, code: true, name: true, moneyKind: true },
  });
  if (!account) throw new AppError(404, "NOT_FOUND", "Account not found");
  const rows = await prisma.$queryRaw<BookRow[]>`
    SELECT * FROM (
      SELECT l.id::text, e.date, e.source_type AS "sourceType", e.source_id::text AS "sourceId",
        e.number, e.source_number AS "sourceNumber", coalesce(e.reason, e.description) AS note,
        e.reversal_of_id IS NOT NULL AS "isReversal", l.debit::text, l.credit::text,
        (sum(l.debit - l.credit) OVER (ORDER BY e.date, e.number, l.id))::text AS balance,
        m.line_id IS NOT NULL AS matched
      FROM erp.journal_lines l
      JOIN erp.journal_entries e ON e.company_id = l.company_id AND e.id = l.entry_id
      LEFT JOIN erp.bank_matches m ON m.line_id = l.id
      WHERE l.company_id = ${companyId}::uuid AND l.account_id = ${accountId}::uuid
    ) book
    WHERE date BETWEEN ${from}::date AND ${to}::date
    ORDER BY date, number, id LIMIT 5000`;
  const [before] = await prisma.$queryRaw<{ opening: string; unmatched: string }[]>`
    SELECT coalesce(sum(l.debit - l.credit) FILTER (WHERE e.date < ${from}::date), 0)::text AS opening,
      coalesce(sum(l.debit - l.credit) FILTER (WHERE m.line_id IS NULL), 0)::text AS unmatched
    FROM erp.journal_lines l
    JOIN erp.journal_entries e ON e.company_id = l.company_id AND e.id = l.entry_id
    LEFT JOIN erp.bank_matches m ON m.line_id = l.id
    WHERE l.company_id = ${companyId}::uuid AND l.account_id = ${accountId}::uuid
      AND e.date <= ${to}::date`;
  const opening = new Decimal(before!.opening);
  const [moneyIn, moneyOut] = [
    sum(rows.map((row) => row.debit)),
    sum(rows.map((row) => row.credit)),
  ];
  const closing = opening.plus(moneyIn).minus(moneyOut);
  const { moneyKind, ...shown } = account;
  return {
    account: { ...shown, kind: moneyKind },
    opening: moneyText(opening),
    moneyIn: moneyText(moneyIn),
    moneyOut: moneyText(moneyOut),
    closing: moneyText(closing),
    /** What the bank statement should say: the book without what the bank has not seen yet. */
    onStatement: moneyText(closing.minus(before!.unmatched)),
    rows: rows.map((row) => ({
      ...row,
      date: fromDate(row.date),
      debit: moneyText(row.debit),
      credit: moneyText(row.credit),
      balance: moneyText(row.balance),
    })),
  };
}

/** Ticks a line of a bank account off against the statement of the bank. */
export async function matchLine(
  auth: AuthContext,
  lineId: string,
  matched: boolean,
  meta: RequestMeta,
) {
  const { companyId, userId } = auth;
  await prisma.$transaction(async (tx) => {
    const line = await tx.journalLine.findFirst({
      where: { companyId, id: lineId, account: { moneyKind: { not: null } } },
      select: { entry: { select: { number: true } }, account: { select: { name: true } } },
    });
    if (!line) throw new AppError(404, "NOT_FOUND", "Line not found");
    if (matched) {
      const data = { lineId, companyId, matchedBy: userId };
      await tx.bankMatch.upsert({ where: { lineId }, create: data, update: {} });
    } else {
      await tx.bankMatch.deleteMany({ where: { companyId, lineId } });
    }
    await auditChange(tx, auth, meta, {
      action: matched ? "account.match" : "account.unmatch",
      targetType: "account",
      after: { name: line.entry.number, account: line.account.name },
    });
  });
}

export async function listJournals({ companyId }: AuthContext, query: ListJournalsQuery) {
  const { search, accountId, from, to, order } = query;
  const contains = { contains: search, mode: "insensitive" } as const;
  const where: Prisma.JournalEntryWhereInput = {
    companyId,
    date: { gte: from && toDate(from), lte: to && toDate(to) },
    lines: accountId ? { some: { accountId } } : undefined,
    OR: search
      ? [{ number: contains }, { sourceNumber: contains }, { description: contains }]
      : undefined,
  };
  const [rows, total] = await Promise.all([
    prisma.journalEntry.findMany({
      where,
      select: {
        id: true,
        number: true,
        date: true,
        sourceType: true,
        sourceId: true,
        sourceNumber: true,
        description: true,
        reason: true,
        reversalOfId: true,
        lines: {
          select: {
            id: true,
            debit: true,
            credit: true,
            account: { select: { code: true, name: true, systemKey: true } },
          },
          orderBy: { debit: "desc" },
        },
      },
      orderBy: [{ date: order }, { number: order }],
      ...toSkipTake(query),
    }),
    prisma.journalEntry.count({ where }),
  ]);
  const data = rows.map(({ lines, date, description, reason, reversalOfId, ...row }) => ({
    ...row,
    date: fromDate(date),
    note: reason ?? description,
    isReversal: reversalOfId !== null,
    amount: moneyText(sum(lines.map((line) => line.debit))),
    lines: lines.map((line) => ({
      ...line,
      debit: moneyText(line.debit),
      credit: moneyText(line.credit),
    })),
  }));
  return { data, meta: pageMeta(query, total) };
}

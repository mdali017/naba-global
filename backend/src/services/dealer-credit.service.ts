import type { CreditSource, CreditTarget } from "../generated/prisma/enums.js";
import { fromDate, toDate } from "../lib/dates.js";
import { AppError } from "../lib/errors.js";
import { Decimal, type DecimalValue, moneyText, sum } from "../lib/money.js";
import type { Db } from "../lib/prisma.js";
import type { DocumentType } from "../config/documents.js";
import { type Actor, type JournalLineInput, postJournals, reverseSource } from "./ledger.service.js";

/**
 * Which money settles which invoice. The database view dealer_debts lists all that a dealer has to
 * pay, dealer_credits all that they paid or were credited. An allocation links the two.
 *
 * The caller always holds the lock on the dealer (lockDealer), so nothing is used twice.
 */
type Amounts = { number: string | null; date: string; total: Decimal; open: Decimal };
export type Debt = Amounts & { target: CreditTarget; targetId: string; dueDate: string };
export type Credit = Amounts & { source: CreditSource; sourceId: string };

type Row = { number: string | null; date: Date; total: string; open: string };
const amounts = (row: Row): Amounts => ({
  number: row.number,
  date: fromDate(row.date),
  total: new Decimal(row.total),
  open: new Decimal(row.open),
});

/** What is still to be paid, in the order it should be paid: the oldest due date first. */
export async function findDebts(db: Db, companyId: string, dealerId: string) {
  const rows = await db.$queryRaw<
    (Row & { target: CreditTarget; targetId: string; dueDate: Date })[]
  >`
    SELECT target::text, target_id::text AS "targetId", number, date, due_date AS "dueDate",
      total::text, open::text
    FROM erp.dealer_debts
    WHERE company_id = ${companyId}::uuid AND dealer_id = ${dealerId}::uuid AND open > 0
    ORDER BY due_date, number NULLS FIRST`;
  return rows.map((row): Debt => ({
    ...amounts(row),
    target: row.target,
    targetId: row.targetId,
    dueDate: fromDate(row.dueDate),
  }));
}

/** What a dealer has with us that is not used yet, the oldest first. */
export async function findCredits(db: Db, companyId: string, dealerId: string) {
  const rows = await db.$queryRaw<(Row & { source: CreditSource; sourceId: string })[]>`
    SELECT source::text, source_id::text AS "sourceId", number, date, total::text, open::text
    FROM erp.dealer_credits
    WHERE company_id = ${companyId}::uuid AND dealer_id = ${dealerId}::uuid AND open > 0
    ORDER BY date, number NULLS FIRST`;
  return rows.map((row): Credit => ({
    ...amounts(row),
    source: row.source,
    sourceId: row.sourceId,
  }));
}

export type WantedAllocation = { target: "OPENING" | "INVOICE" | "COMMISSION"; targetId: string; amount: string };

const exceedsDue = (message: string, open: DecimalValue) =>
  new AppError(409, "EXCEEDS_DUE", message, { open: moneyText(open) });

/** Shares a credit out: as wanted, or over the oldest debts. */
function shareOut(debts: Debt[], available: Decimal, wanted?: WantedAllocation[]) {
  if (wanted) {
    const rows = wanted.map(({ target, targetId, amount }) => {
      const debt = debts.find((row) => row.target === target && row.targetId === targetId);
      if (!debt || debt.open.lt(amount)) throw exceedsDue("More than is still open", debt?.open ?? 0);
      return { debt, amount: new Decimal(amount) };
    });
    if (sum(rows.map((row) => row.amount)).gt(available)) {
      throw exceedsDue("More than the payment", available);
    }
    return rows;
  }
  const rows: { debt: Debt; amount: Decimal }[] = [];
  let left = available;
  for (const debt of debts) {
    const amount = Decimal.min(left, debt.open);
    if (amount.lte(0)) break;
    rows.push({ debt, amount });
    left = left.minus(amount);
  }
  return rows;
}

type NewCredit = {
  source: CreditSource;
  sourceId: string;
  dealerId: string;
  available: Decimal;
  date: string;
  /** This invoice comes before older ones: the one that a credit note is about. */
  first?: string;
};

/**
 * Uses a new credit for what the dealer owes and returns how much of it was used. The caller posts
 * the journal: what was used lowers the receivable, the rest is an advance (see creditLines).
 */
export async function useCredit(
  db: Db,
  { companyId }: Actor,
  { source, sourceId, dealerId, available, date, first }: NewCredit,
  wanted?: WantedAllocation[],
) {
  const debts = await findDebts(db, companyId, dealerId);
  if (first) debts.sort((a, b) => Number(b.targetId === first) - Number(a.targetId === first));
  const rows = shareOut(debts, available, wanted);
  await db.dealerAllocation.createMany({
    data: rows.map(({ debt, amount }) => ({
      companyId,
      dealerId,
      source,
      sourceId,
      target: debt.target,
      targetId: debt.targetId,
      amount: moneyText(amount),
      date: toDate(date),
    })),
  });
  return sum(rows.map((row) => row.amount));
}

/** The dealer's side of a journal for a new credit. */
export const creditLines = (dealerId: string, total: Decimal, used: Decimal): JournalLineInput[] => [
  { account: "receivables", credit: used, dealerId },
  { account: "dealerAdvances", credit: total.minus(used), dealerId },
];

/** Under which name the journals of each kind of credit are found. */
const journalSource: Record<CreditSource, "dealer" | DocumentType> = {
  OPENING: "dealer",
  PAYMENT: "receipt",
  CREDIT_NOTE: "creditNote",
  COMMISSION: "commission",
};

/** Moves money between advance and receivable, as a journal of the credit it belongs to. */
async function postAdvance(
  db: Db,
  actor: Actor,
  { source, sourceId, number }: Pick<Credit, "source" | "sourceId" | "number">,
  date: string,
  lines: JournalLineInput[],
) {
  const journal = { sourceType: journalSource[source], sourceId };
  const earlier = await db.journalEntry.count({
    where: {
      companyId: actor.companyId,
      ...journal,
      event: { startsWith: "advance:" },
      reversalOfId: null,
    },
  });
  const event = `advance:${earlier + 1}`;
  await postJournals(db, actor, [
    { ...journal, date, event, sourceNumber: number ?? undefined, lines },
  ]);
}

/** Settles open debts with money that the dealer already has with us, the oldest first. */
export async function applyAdvances(db: Db, actor: Actor, dealerId: string, date: string) {
  const { companyId } = actor;
  const credits = await findCredits(db, companyId, dealerId);
  let total = new Decimal(0);
  for (const credit of credits) {
    const { source, sourceId, open: available } = credit;
    const used = await useCredit(db, actor, { source, sourceId, dealerId, available, date });
    if (used.isZero()) break;
    total = total.plus(used);
    await postAdvance(db, actor, credit, date, [
      { account: "dealerAdvances", debit: used, dealerId },
      { account: "receivables", credit: used, dealerId },
    ]);
  }
  return total;
}

/** Undoes a payment, credit note or commission: what it settled is open again. */
export async function reverseCredit(
  db: Db,
  actor: Actor,
  { source, sourceId }: { source: CreditSource; sourceId: string },
  reversal: { date: string; reason: string },
) {
  const { companyId } = actor;
  const active = { companyId, source, sourceId, voidedAt: null };
  if ((await db.dealerAllocation.count({ where: { ...active, target: "REFUND" } })) > 0) {
    throw new AppError(409, "HAS_REFUND", "Part of it was already given back to the dealer");
  }
  await reverseSource(db, actor, { sourceType: journalSource[source], sourceId }, reversal);
  await db.dealerAllocation.updateMany({ where: active, data: { voidedAt: new Date() } });
}

/** Gives back what settled a debt that does not count any more: it is an advance again. */
export async function releaseDebt(
  db: Db,
  actor: Actor,
  dealerId: string,
  debt: { target: CreditTarget; targetId: string },
  date: string,
) {
  const { companyId } = actor;
  const active = { companyId, dealerId, ...debt, voidedAt: null };
  const rows = await db.dealerAllocation.groupBy({
    by: ["source", "sourceId"],
    where: active,
    _sum: { amount: true },
  });
  await db.dealerAllocation.updateMany({ where: active, data: { voidedAt: new Date() } });
  for (const { source, sourceId, _sum } of rows) {
    const amount = new Decimal(_sum.amount ?? 0);
    await postAdvance(db, actor, { source, sourceId, number: null }, date, [
      { account: "receivables", debit: amount, dealerId },
      { account: "dealerAdvances", credit: amount, dealerId },
    ]);
  }
}

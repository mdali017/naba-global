import { randomUUID } from "node:crypto";
import { z } from "zod";
import { type AccountKey, builtInAccounts } from "../config/accounts.js";
import { fromDate, toDate } from "../lib/dates.js";
import { AppError } from "../lib/errors.js";
import { Decimal, type DecimalValue, moneyText, signedMoneySchema, sum } from "../lib/money.js";
import { type Db, isUniqueViolation } from "../lib/prisma.js";
import { daySchema } from "../lib/schemas.js";
import type { AuthContext } from "../modules/auth/auth.repository.js";
import { auditChange, type RequestMeta } from "./audit.service.js";
import { takeNumber, takeNumbers } from "./sequence.service.js";

export type Actor = { companyId: string; userId: string };

export type JournalLineInput = (
  | { account: AccountKey }
  | { /** For accounts the company made itself, such as a bank account. */ accountId: string }
) & {
  debit?: DecimalValue;
  credit?: DecimalValue;
  dealerId?: string;
  supplierId?: string;
};

export type JournalInput = {
  /** Day in Bangladesh, such as 2026-12-31. */
  date: string;
  /** What is posted. The same source and event can only be posted once. */
  sourceType: string;
  sourceId: string;
  event: string;
  sourceNumber?: string;
  description?: string;
  lines: JournalLineInput[];
};

/** Adds the built-in accounts that a company does not have yet. */
export async function ensureAccounts(db: Db, companyId: string) {
  await db.account.createMany({
    data: Object.entries(builtInAccounts).map(([systemKey, account]) => ({
      companyId,
      systemKey,
      ...account,
    })),
    skipDuplicates: true,
  });
}

async function findAccounts(db: Db, companyId: string, keys: AccountKey[]) {
  const wanted = [...new Set(keys)];
  const find = async () =>
    new Map(
      (
        await db.account.findMany({
          where: { companyId, systemKey: { in: wanted } },
          select: { id: true, systemKey: true },
        })
      ).map((account) => [account.systemKey, account.id]),
    );

  const found = await find();
  if (found.size === wanted.length) return found;
  await ensureAccounts(db, companyId);
  return find();
}

/** Makes the row that says until when the books are closed. A new company does not have it yet. */
export const ensureProfile = (db: Db, companyId: string) =>
  db.companyProfile.createMany({ data: [{ companyId }], skipDuplicates: true });

/** Refuses a day in a closed period, and keeps the period from being closed until the posting is done. */
export async function assertOpen(db: Db, companyId: string, date: string) {
  const lock = () => db.$queryRaw<{ closed: Date | null }[]>`
    SELECT books_closed_through AS closed FROM erp.company_profiles
    WHERE company_id = ${companyId}::uuid FOR SHARE`;
  let [profile] = await lock();
  if (!profile) {
    // Without a row there is nothing to hold, and the posting would slip into a period that is
    // being closed at this moment.
    await ensureProfile(db, companyId);
    [profile] = await lock();
  }
  if (profile?.closed && date <= fromDate(profile.closed)) {
    throw new AppError(409, "PERIOD_CLOSED", "This date is in a closed period");
  }
}

function toAmounts(input: JournalInput) {
  const lines = input.lines
    .map((line) => ({
      ...line,
      debit: new Decimal(line.debit ?? 0),
      credit: new Decimal(line.credit ?? 0),
    }))
    .filter((line) => !line.debit.isZero() || !line.credit.isZero());

  // A mistake in our own rules, not in what the user entered. The database checks it again.
  const debit = sum(lines.map((line) => line.debit));
  if (lines.length < 2 || !debit.equals(sum(lines.map((line) => line.credit)))) {
    throw new Error(`Journal for ${input.sourceType} ${input.event} does not balance`);
  }
  return lines;
}

/** Posts balanced journals together. Call it in the transaction that saves what is being posted. */
export async function postJournals(db: Db, { companyId, userId }: Actor, inputs: JournalInput[]) {
  if (inputs.length === 0) return [];
  const entries = inputs.map((input) => ({ ...input, id: randomUUID(), lines: toAmounts(input) }));
  for (const date of new Set(inputs.map((input) => input.date))) {
    await assertOpen(db, companyId, date);
  }
  const keys = entries.flatMap((entry) =>
    entry.lines.flatMap((line) => ("account" in line ? [line.account] : [])),
  );
  const accounts = await findAccounts(db, companyId, keys);
  const numbers = await takeNumbers(db, companyId, "journal", entries.length);

  try {
    await db.journalEntry.createMany({
      data: entries.map((entry, index) => ({
        id: entry.id,
        companyId,
        number: numbers[index]!,
        date: toDate(entry.date),
        sourceType: entry.sourceType,
        sourceId: entry.sourceId,
        event: entry.event,
        sourceNumber: entry.sourceNumber,
        description: entry.description,
        postedBy: userId,
      })),
    });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    throw new AppError(409, "ALREADY_POSTED", "This was already posted");
  }
  await db.journalLine.createMany({
    data: entries.flatMap((entry) =>
      entry.lines.map((line) => ({
        companyId,
        entryId: entry.id,
        accountId: "account" in line ? accounts.get(line.account)! : line.accountId,
        debit: moneyText(line.debit),
        credit: moneyText(line.credit),
        dealerId: line.dealerId,
        supplierId: line.supplierId,
      })),
    ),
  });
  return entries.map((entry, index) => ({ id: entry.id, number: numbers[index]! }));
}

export async function postJournal(db: Db, actor: Actor, input: JournalInput) {
  const [entry] = await postJournals(db, actor, [input]);
  return entry!;
}

type Reversal = { date: string; reason: string };

/** Posts the same journal the other way round. The original stays as it is. */
export async function reverseJournal(
  db: Db,
  { companyId, userId }: Actor,
  entryId: string,
  { date, reason }: Reversal,
) {
  const entry = await db.journalEntry.findFirst({
    where: { companyId, id: entryId },
    include: { lines: true },
  });
  if (!entry) throw new AppError(404, "NOT_FOUND", "Journal not found");
  if (entry.reversalOfId) throw new AppError(409, "ALREADY_REVERSED", "This is a reversal itself");
  await assertOpen(db, companyId, date);

  try {
    return await db.journalEntry.create({
      data: {
        companyId,
        number: await takeNumber(db, companyId, "journal"),
        date: toDate(date),
        sourceType: entry.sourceType,
        sourceId: entry.sourceId,
        event: `${entry.event}/reversal`,
        sourceNumber: entry.sourceNumber,
        description: entry.description,
        reversalOfId: entry.id,
        reason,
        postedBy: userId,
        lines: {
          create: entry.lines.map(({ accountId, debit, credit, dealerId, supplierId }) => ({
            accountId,
            debit: credit,
            credit: debit,
            dealerId,
            supplierId,
          })),
        },
      },
      select: { id: true, number: true },
    });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    throw new AppError(409, "ALREADY_REVERSED", "This was already reversed");
  }
}

/** Reverses everything that was posted for a document. */
export async function reverseSource(
  db: Db,
  actor: Actor,
  source: { sourceType: string; sourceId: string },
  reversal: Reversal,
) {
  const entries = await db.journalEntry.findMany({
    where: { companyId: actor.companyId, ...source, reversalOfId: null, reversedBy: null },
    select: { id: true },
    orderBy: { number: "asc" },
  });
  for (const { id } of entries) await reverseJournal(db, actor, id, reversal);
}

type Party = "dealer" | "supplier";

const partyAccounts: Record<Party, AccountKey[]> = {
  dealer: ["receivables", "dealerAdvances"],
  supplier: ["payables", "supplierAdvances"],
};

/**
 * What dealers owe us, or what we owe suppliers, straight from the ledger.
 * A negative balance is an advance. Parties without postings are not in the map.
 */
export async function partyBalances(db: Db, companyId: string, party: Party, ids: string[]) {
  const column = party === "dealer" ? "dealerId" : "supplierId";
  const rows = await db.journalLine.groupBy({
    by: [column],
    where: {
      companyId,
      [column]: { in: ids },
      account: { systemKey: { in: partyAccounts[party] } },
    },
    _sum: { debit: true, credit: true },
  });
  return new Map(
    rows.map((row) => {
      const owedToUs = new Decimal(row._sum.debit ?? 0).minus(row._sum.credit ?? 0);
      return [row[column]!, party === "dealer" ? owedToUs : owedToUs.negated()];
    }),
  );
}

/** Lines for an opening balance. Positive: the dealer owes us, or we owe the supplier. */
function openingLines(party: Party, id: string, amount: Decimal): JournalLineInput[] {
  const size = amount.abs();
  const isAdvance = amount.isNegative();
  if (party === "dealer") {
    return isAdvance
      ? [
          { account: "openingBalances", debit: size },
          { account: "dealerAdvances", credit: size, dealerId: id },
        ]
      : [
          { account: "receivables", debit: size, dealerId: id },
          { account: "openingBalances", credit: size },
        ];
  }
  return isAdvance
    ? [
        { account: "supplierAdvances", debit: size, supplierId: id },
        { account: "openingBalances", credit: size },
      ]
    : [
        { account: "openingBalances", debit: size },
        { account: "payables", credit: size, supplierId: id },
      ];
}

const openingWhere = (companyId: string, party: Party, id: string) => ({
  companyId,
  sourceType: party,
  sourceId: id,
  event: { startsWith: "opening:" },
  reversalOfId: null,
});

/** The opening balance that counts, if there is one. */
export async function findOpening(db: Db, companyId: string, party: Party, id: string) {
  const entry = await db.journalEntry.findFirst({
    where: { ...openingWhere(companyId, party, id), reversedBy: null },
    include: { lines: { where: { [`${party}Id`]: id } } },
  });
  const line = entry?.lines[0];
  if (!entry || !line) return null;
  const owedToUs = new Decimal(line.debit).minus(line.credit);
  return {
    entryId: entry.id,
    date: fromDate(entry.date),
    amount: moneyText(party === "dealer" ? owedToUs : owedToUs.negated()),
  };
}

export const openingSchema = z.object({
  amount: signedMoneySchema,
  date: daySchema,
  reason: z.string().trim().min(3).max(300).optional(),
});
export type OpeningInput = z.infer<typeof openingSchema>;

/** An opening balance is a posting in the books, so it needs the permission to post. */
export function assertMayPost(auth: AuthContext, amount: string) {
  if (new Decimal(amount).isZero() || auth.permissions.includes("accounts.post")) return;
  throw new AppError(403, "FORBIDDEN", "Needs permission accounts.post");
}

/**
 * Sets the opening balance. An earlier one is reversed first, which needs a reason and the
 * permission to reverse. The caller holds a lock on the dealer or supplier.
 */
export async function setOpening(
  db: Db,
  auth: AuthContext,
  meta: RequestMeta,
  party: { type: Party; id: string; name: string },
  { amount, date, reason }: OpeningInput,
) {
  const { companyId } = auth;
  const { type, id, name } = party;
  const current = await findOpening(db, companyId, type, id);
  if (current) {
    if (!auth.permissions.includes("accounts.reverse")) {
      throw new AppError(403, "FORBIDDEN", "Needs permission accounts.reverse");
    }
    if (!reason) throw new AppError(422, "VALIDATION_FAILED", "A reason is needed");
    await reverseJournal(db, auth, current.entryId, { date: current.date, reason });
  }
  const value = new Decimal(amount);
  if (!value.isZero()) {
    const earlier = await db.journalEntry.count({ where: openingWhere(companyId, type, id) });
    await postJournal(db, auth, {
      date,
      sourceType: type,
      sourceId: id,
      event: `opening:${earlier + 1}`,
      lines: openingLines(type, id, value),
    });
  }
  await auditChange(db, auth, meta, {
    action: `${type}.opening`,
    targetType: type,
    targetId: id,
    before: { name, openingBalance: current?.amount ?? "0.00" },
    after: { name, openingBalance: moneyText(value), date },
    reason,
  });
}

/** First opening balances of new dealers or suppliers. Zero means there is none. */
export async function postOpenings(
  db: Db,
  actor: Actor,
  party: Party,
  openings: { id: string; amount: string; date: string }[],
) {
  await postJournals(
    db,
    actor,
    openings
      .filter(({ amount }) => !new Decimal(amount).isZero())
      .map(({ id, amount, date }) => ({
        date,
        sourceType: party,
        sourceId: id,
        event: "opening:1",
        lines: openingLines(party, id, new Decimal(amount)),
      })),
  );
}

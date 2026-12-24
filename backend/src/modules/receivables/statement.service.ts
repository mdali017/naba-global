import { fromDate, toDate } from "../../lib/dates.js";
import { AppError } from "../../lib/errors.js";
import { Decimal, moneyText, sum } from "../../lib/money.js";
import { prisma } from "../../lib/prisma.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { dealerScope } from "../dealers/dealers.repository.js";

const partyAccounts = { systemKey: { in: ["receivables", "dealerAdvances"] } };

/**
 * A dealer's account from day to day, straight from the journals. Moving an advance to an invoice
 * changes nothing in what they owe, so it is not shown.
 */
export async function getStatement(
  auth: AuthContext,
  dealerId: string,
  { from, to }: { from: string; to: string },
) {
  const { companyId } = auth;
  const dealer = await prisma.dealer.findFirst({
    where: { AND: [dealerScope(auth), { id: dealerId }] },
    select: { id: true, code: true, name: true, billingAddress: true, mobile: true },
  });
  if (!dealer) throw new AppError(404, "NOT_FOUND", "Dealer not found");

  const lines = { companyId, dealerId, account: partyAccounts };
  const { _sum } = await prisma.journalLine.aggregate({
    where: { ...lines, entry: { date: { lt: toDate(from) } } },
    _sum: { debit: true, credit: true },
  });
  const opening = new Decimal(_sum.debit ?? 0).minus(_sum.credit ?? 0);
  const entries = await prisma.journalEntry.findMany({
    where: { companyId, date: { gte: toDate(from), lte: toDate(to) }, lines: { some: lines } },
    select: {
      id: true,
      date: true,
      sourceType: true,
      sourceId: true,
      sourceNumber: true,
      description: true,
      reason: true,
      reversalOfId: true,
      lines: { where: lines, select: { debit: true, credit: true } },
    },
    orderBy: [{ date: "asc" }, { number: "asc" }],
  });

  let balance = opening;
  const rows = entries.flatMap((entry) => {
    const change = sum(entry.lines.map((line) => new Decimal(line.debit).minus(line.credit)));
    if (change.isZero()) return [];
    balance = balance.plus(change);
    return [
      {
        id: entry.id,
        date: fromDate(entry.date),
        type: entry.sourceType,
        sourceId: entry.sourceId,
        number: entry.sourceNumber,
        note: entry.reason ?? entry.description,
        isReversal: entry.reversalOfId !== null,
        debit: moneyText(Decimal.max(change, 0)),
        credit: moneyText(Decimal.max(change.negated(), 0)),
        balance: moneyText(balance),
      },
    ];
  });
  return {
    dealer,
    from,
    to,
    opening: moneyText(opening),
    debit: moneyText(sum(rows.map((row) => row.debit))),
    credit: moneyText(sum(rows.map((row) => row.credit))),
    closing: moneyText(balance),
    rows,
  };
}

export type Statement = Awaited<ReturnType<typeof getStatement>>;

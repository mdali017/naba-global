import type { Prisma } from "../../generated/prisma/client.js";
import { fromDate, today, toDate } from "../../lib/dates.js";
import { AppError } from "../../lib/errors.js";
import { Decimal, moneyText, sum } from "../../lib/money.js";
import { pageMeta, toSkipTake } from "../../lib/pagination.js";
import { prisma } from "../../lib/prisma.js";
import { auditChange, type RequestMeta } from "../../services/audit.service.js";
import { applyAdvances, findCredits, findDebts } from "../../services/dealer-credit.service.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { dealerScope, lockDealer } from "../dealers/dealers.repository.js";
import type { FollowUpInput, ListReceivablesQuery } from "./receivables.schema.js";

const notFound = () => new AppError(404, "NOT_FOUND", "Dealer not found");

/** How many days an amount is past its due date, in the steps of the SRD. */
const buckets = ["current", "days30", "days60", "days90", "older"] as const;
type Buckets = Record<(typeof buckets)[number], string>;

type Ageing = Buckets & { dealerId: string; due: string; overdue: string };

const ageingOf = (companyId: string) => prisma.$queryRaw<Ageing[]>`
  WITH aged AS (
    SELECT dealer_id, open, ${today()}::date - due_date AS late
    FROM erp.dealer_debts WHERE company_id = ${companyId}::uuid AND open > 0
  )
  SELECT dealer_id::text AS "dealerId",
    SUM(open)::text AS due,
    COALESCE(SUM(open) FILTER (WHERE late > 0), 0)::text AS overdue,
    COALESCE(SUM(open) FILTER (WHERE late <= 0), 0)::text AS current,
    COALESCE(SUM(open) FILTER (WHERE late BETWEEN 1 AND 30), 0)::text AS "days30",
    COALESCE(SUM(open) FILTER (WHERE late BETWEEN 31 AND 60), 0)::text AS "days60",
    COALESCE(SUM(open) FILTER (WHERE late BETWEEN 61 AND 90), 0)::text AS "days90",
    COALESCE(SUM(open) FILTER (WHERE late > 90), 0)::text AS older
  FROM aged GROUP BY dealer_id`;

const advancesOf = (companyId: string) => prisma.$queryRaw<{ dealerId: string; open: string }[]>`
  SELECT dealer_id::text AS "dealerId", SUM(open)::text AS open
  FROM erp.dealer_credits WHERE company_id = ${companyId}::uuid AND open > 0 GROUP BY dealer_id`;

const nothing: Omit<Ageing, "dealerId"> = {
  due: "0",
  overdue: "0",
  current: "0",
  days30: "0",
  days60: "0",
  days90: "0",
  older: "0",
};

/** Follow-ups whose day has come. */
const isDue = { doneAt: null, nextDate: { lte: toDate(today()) } } as const;

/**
 * What every dealer owes and has with us, side by side. A few thousand dealers at most, so they are
 * put together here and not in the database.
 */
export async function listReceivables(
  auth: AuthContext,
  query: ListReceivablesQuery,
  page: { skip: number; take: number } = toSkipTake(query),
) {
  const { companyId } = auth;
  const { search, state, salesExecutiveId, sort, order } = query;
  const contains = { contains: search, mode: "insensitive" } as const;
  const dealers = await prisma.dealer.findMany({
    where: {
      AND: [
        dealerScope(auth),
        search ? { OR: [{ name: contains }, { code: contains }, { mobile: contains }] } : {},
      ],
      salesExecutiveId,
      followUps: state === "followUp" ? { some: isDue } : undefined,
    },
    select: {
      id: true,
      code: true,
      name: true,
      mobile: true,
      salesExecutive: { select: { user: { select: { id: true, name: true } } } },
      followUps: {
        where: { doneAt: null, nextDate: { not: null } },
        select: { nextDate: true },
        orderBy: { nextDate: "asc" },
        take: 1,
      },
    },
    orderBy: [{ name: "asc" }, { id: "asc" }],
  });
  const debts = new Map((await ageingOf(companyId)).map((row) => [row.dealerId, row]));
  const credits = new Map((await advancesOf(companyId)).map((row) => [row.dealerId, row.open]));
  const cheques = new Map(
    (
      await prisma.dealerPayment.groupBy({
        by: ["dealerId"],
        where: { companyId, status: "PENDING_CLEARANCE" },
        _sum: { amount: true },
      })
    ).map((row) => [row.dealerId, row._sum.amount]),
  );

  const rows = dealers
    .map(({ salesExecutive, followUps, ...dealer }) => {
      const { due, overdue, ...ages } = debts.get(dealer.id) ?? nothing;
      return {
        ...dealer,
        salesExecutive: salesExecutive?.user ?? null,
        due: new Decimal(due),
        overdue: new Decimal(overdue),
        advance: new Decimal(credits.get(dealer.id) ?? 0),
        pendingCheques: new Decimal(cheques.get(dealer.id) ?? 0),
        ages,
        nextFollowUp: followUps[0]?.nextDate ? fromDate(followUps[0].nextDate) : null,
      };
    })
    .filter((row) => {
      if (state === "overdue") return row.overdue.gt(0);
      if (state === "due") return row.due.gt(0);
      if (state === "advance") return row.advance.gt(0);
      return true;
    });
  const sign = order === "asc" ? 1 : -1;
  if (sort === "name") {
    if (order === "desc") rows.reverse();
  } else {
    // By name when the amounts are the same: the sort keeps the order it finds.
    rows.sort((a, b) => sign * a[sort].comparedTo(b[sort]));
  }

  const total = (pick: (row: (typeof rows)[number]) => Prisma.Decimal | string) =>
    moneyText(sum(rows.map(pick)));
  const data = rows.slice(page.skip, page.skip + page.take).map(({ ages, ...row }) => ({
    ...row,
    due: moneyText(row.due),
    overdue: moneyText(row.overdue),
    advance: moneyText(row.advance),
    pendingCheques: moneyText(row.pendingCheques),
    ...toMoney(ages),
  }));
  return {
    data,
    meta: {
      ...pageMeta(query, rows.length),
      totals: {
        due: total((row) => row.due),
        overdue: total((row) => row.overdue),
        advance: total((row) => row.advance),
        pendingCheques: total((row) => row.pendingCheques),
        ...(Object.fromEntries(buckets.map((key) => [key, total((row) => row.ages[key])])) as Buckets),
      },
      /** For the reminder on the page: dealers to call today or earlier. */
      followUpsDue: await prisma.followUp.count({
        where: { companyId, ...isDue, dealer: dealerScope(auth) },
      }),
    },
  };
}

const toMoney = (ages: Buckets) =>
  Object.fromEntries(buckets.map((key) => [key, moneyText(ages[key])])) as Buckets;

/** Everything about one dealer's money: open invoices, advances, cheques and follow-ups. */
export async function getReceivable(auth: AuthContext, dealerId: string) {
  const { companyId } = auth;
  const dealer = await prisma.dealer.findFirst({
    where: { AND: [dealerScope(auth), { id: dealerId }] },
    select: {
      id: true,
      code: true,
      name: true,
      mobile: true,
      creditMode: true,
      creditLimit: true,
      creditDays: true,
    },
  });
  if (!dealer) throw notFound();
  const [debts, credits, cheques, followUps] = [
    await findDebts(prisma, companyId, dealerId),
    await findCredits(prisma, companyId, dealerId),
    await prisma.dealerPayment.findMany({
      where: { companyId, dealerId, status: { in: ["CLAIMED", "PENDING_CLEARANCE"] } },
      select: {
        id: true,
        number: true,
        date: true,
        amount: true,
        method: true,
        status: true,
        chequeDate: true,
      },
      orderBy: { number: "asc" },
    }),
    await prisma.followUp.findMany({
      where: { companyId, dealerId },
      select: {
        id: true,
        note: true,
        nextDate: true,
        createdAt: true,
        doneAt: true,
        assignee: { select: { user: { select: { id: true, name: true } } } },
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
  ];
  const [due, advance] = [
    sum(debts.map((debt) => debt.open)),
    sum(credits.map((credit) => credit.open)),
  ];
  const overdue = sum(debts.filter((debt) => debt.dueDate < today()).map((debt) => debt.open));
  return {
    dealer: { ...dealer, creditLimit: moneyText(dealer.creditLimit) },
    due: moneyText(due),
    overdue: moneyText(overdue),
    advance: moneyText(advance),
    balance: moneyText(due.minus(advance)),
    pendingCheques: moneyText(
      sum(cheques.filter((row) => row.status === "PENDING_CLEARANCE").map((row) => row.amount)),
    ),
    debts: debts.map((debt) => ({
      ...debt,
      total: moneyText(debt.total),
      open: moneyText(debt.open),
      isOverdue: debt.dueDate < today(),
    })),
    credits: credits.map((credit) => ({
      ...credit,
      total: moneyText(credit.total),
      open: moneyText(credit.open),
    })),
    waiting: cheques.map((row) => ({
      ...row,
      date: fromDate(row.date),
      chequeDate: row.chequeDate && fromDate(row.chequeDate),
      amount: moneyText(row.amount),
    })),
    followUps: followUps.map(({ assignee, nextDate, ...row }) => ({
      ...row,
      nextDate: nextDate && fromDate(nextDate),
      assignee: assignee?.user ?? null,
    })),
  };
}

async function findName(auth: AuthContext, dealerId: string) {
  const dealer = await prisma.dealer.findFirst({
    where: { AND: [dealerScope(auth), { id: dealerId }] },
    select: { name: true },
  });
  if (!dealer) throw notFound();
  return dealer.name;
}

/** Uses the dealer's advance for their open invoices, the oldest first. */
export async function settleDealer(auth: AuthContext, dealerId: string, meta: RequestMeta) {
  const name = await findName(auth, dealerId);
  await prisma.$transaction(async (tx) => {
    await lockDealer(tx, auth.companyId, dealerId);
    const used = await applyAdvances(tx, auth, dealerId, today());
    if (used.isZero()) {
      throw new AppError(409, "EXCEEDS_DUE", "Nothing to settle", { open: "0.00" });
    }
    await auditChange(tx, auth, meta, {
      action: "receivable.settle",
      targetType: "dealer",
      targetId: dealerId,
      after: { name, amount: moneyText(used) },
    });
  });
}

export async function addFollowUp(
  auth: AuthContext,
  dealerId: string,
  { note, nextDate, assignedTo }: FollowUpInput,
  meta: RequestMeta,
) {
  const { companyId, userId } = auth;
  const name = await findName(auth, dealerId);
  if (assignedTo) {
    const found = await prisma.membership.count({ where: { companyId, userId: assignedTo } });
    if (found === 0) throw new AppError(422, "VALIDATION_FAILED", "Not a user of this company");
  }
  return prisma.$transaction(async (tx) => {
    const { id } = await tx.followUp.create({
      data: {
        companyId,
        dealerId,
        note,
        nextDate: nextDate && toDate(nextDate),
        assignedTo: assignedTo ?? userId,
        createdBy: userId,
      },
      select: { id: true },
    });
    await auditChange(tx, auth, meta, {
      action: "receivable.follow_up",
      targetType: "dealer",
      targetId: dealerId,
      after: { name, note, nextDate },
    });
    return { id };
  });
}

export async function finishFollowUp(auth: AuthContext, id: string, meta: RequestMeta) {
  const { companyId } = auth;
  const row = await prisma.followUp.findFirst({
    where: { companyId, id, dealer: dealerScope(auth) },
    select: { note: true, dealerId: true, doneAt: true, dealer: { select: { name: true } } },
  });
  if (!row) throw new AppError(404, "NOT_FOUND", "Follow-up not found");
  if (row.doneAt) return;
  await prisma.$transaction(async (tx) => {
    await tx.followUp.update({ where: { id }, data: { doneAt: new Date() } });
    await auditChange(tx, auth, meta, {
      action: "receivable.follow_up_done",
      targetType: "dealer",
      targetId: row.dealerId,
      after: { name: row.dealer.name, note: row.note },
    });
  });
}

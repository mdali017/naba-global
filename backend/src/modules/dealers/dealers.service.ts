import { randomUUID } from "node:crypto";
import { AppError } from "../../lib/errors.js";
import { Decimal, moneyText, roundMoney } from "../../lib/money.js";
import { pageMeta } from "../../lib/pagination.js";
import { type Db, isForeignKeyViolation, isUniqueViolation, prisma } from "../../lib/prisma.js";
import { auditChange, type RequestMeta } from "../../services/audit.service.js";
import { withCodes } from "../../services/code.service.js";
import {
  assertMayPost,
  findOpening,
  type OpeningInput,
  partyBalances,
  postOpenings,
  setOpening,
} from "../../services/ledger.service.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { assertMasters } from "../masters/masters.service.js";
import { computeOrderDisplayStates } from "../orders/orders.service.js";
import * as repository from "./dealers.repository.js";
import type { DealerInput, ListDealersQuery, NewDealerInput } from "./dealers.schema.js";

const codeTaken = () => new AppError(409, "CODE_TAKEN", "Another dealer has this code");
const notFound = () => new AppError(404, "NOT_FOUND", "Dealer not found");

type DealerOrderTotals = {
  orderCount: number;
  totalAmount: Decimal;
  paidAmount: Decimal;
  dueAmount: Decimal;
};

const emptyTotals = (): DealerOrderTotals => ({
  orderCount: 0,
  totalAmount: new Decimal(0),
  paidAmount: new Decimal(0),
  dueAmount: new Decimal(0),
});

/**
 * Active order totals (Processing + Complete, excluding Cancelled) per dealer using the exact
 * same deduplicated payment & due logic as /orders and /finance/sales-report.
 */
async function dealerOrderTotals(companyId: string, dealerIds: string[]) {
  const map = new Map<string, DealerOrderTotals>();
  if (dealerIds.length === 0) return map;
  const orders = await prisma.salesOrder.findMany({
    where: { companyId, dealerId: { in: dealerIds } },
    select: { id: true, number: true, dealerId: true, status: true, total: true },
  });
  if (orders.length === 0) return map;
  const states = await computeOrderDisplayStates(prisma, companyId, orders);
  for (const order of orders) {
    const state = states.get(order.id);
    if (!state || state.displayStatus === "CANCELLED") continue;
    const entry = map.get(order.dealerId) ?? emptyTotals();
    entry.orderCount += 1;
    entry.totalAmount = entry.totalAmount.plus(order.total);
    entry.paidAmount = entry.paidAmount.plus(state.paidAmount);
    entry.dueAmount = entry.dueAmount.plus(state.dueAmount);
    map.set(order.dealerId, entry);
  }
  return map;
}

const present = (
  row: repository.DealerRow,
  balances: Map<string, Decimal>,
  totals: Map<string, DealerOrderTotals>,
) => {
  const t = totals.get(row.id) ?? emptyTotals();
  return {
    ...row,
    creditLimit: moneyText(row.creditLimit),
    balance: moneyText(balances.get(row.id) ?? 0),
    orderCount: t.orderCount,
    totalAmount: moneyText(t.totalAmount),
    paidAmount: moneyText(t.paidAmount),
    dueAmount: moneyText(t.dueAmount),
  };
};

export async function getDealersSummary(auth: AuthContext, query: ListDealersQuery) {
  const { search, status, division, district, territoryId, salesExecutiveId } = query;
  const contains = { contains: search, mode: "insensitive" } as const;
  const dealers = await prisma.dealer.findMany({
    where: {
      AND: [
        repository.dealerScope(auth),
        search
          ? {
              OR: [
                { code: contains },
                { name: contains },
                { contactPerson: contains },
                { mobile: contains },
              ],
            }
          : {},
      ],
      isActive: status ? status === "active" : undefined,
      division,
      district,
      territoryId,
      salesExecutiveId,
    },
    select: { id: true, isActive: true },
  });
  const ids = dealers.map((d) => d.id);
  const totals = await dealerOrderTotals(auth.companyId, ids);

  let activeCount = 0;
  let dealersWithDueCount = 0;
  let totalOrders = 0;
  let totalAmount = new Decimal(0);
  let totalPaid = new Decimal(0);
  let totalDue = new Decimal(0);
  for (const dealer of dealers) {
    if (dealer.isActive) activeCount += 1;
    const t = totals.get(dealer.id);
    if (!t) continue;
    totalOrders += t.orderCount;
    totalAmount = totalAmount.plus(t.totalAmount);
    totalPaid = totalPaid.plus(t.paidAmount);
    totalDue = totalDue.plus(t.dueAmount);
    if (t.dueAmount.gt(0)) dealersWithDueCount += 1;
  }
  const collectedPercent = totalAmount.gt(0)
    ? roundMoney(totalPaid.times(100).dividedBy(totalAmount)).toFixed(2)
    : null;

  return {
    totalDealers: dealers.length,
    activeCount,
    inactiveCount: dealers.length - activeCount,
    dealersWithDueCount,
    totalOrders,
    totalAmount: moneyText(totalAmount),
    totalPaid: moneyText(totalPaid),
    totalDue: moneyText(totalDue),
    collectedPercent,
  };
}

export async function listDealers(
  auth: AuthContext,
  query: ListDealersQuery,
  page?: { skip: number; take: number },
) {
  const { rows, total } = await repository.findDealers(auth, query, page);
  const ids = rows.map((row) => row.id);
  const [balances, totals] = await Promise.all([
    partyBalances(prisma, auth.companyId, "dealer", ids),
    dealerOrderTotals(auth.companyId, ids),
  ]);
  return { data: rows.map((row) => present(row, balances, totals)), meta: pageMeta(query, total) };
}

export async function getDealer(auth: AuthContext, id: string) {
  const row = await repository.findDealer(prisma, auth, id);
  if (!row) throw notFound();
  const [balances, totals, opening] = await Promise.all([
    partyBalances(prisma, auth.companyId, "dealer", [id]),
    dealerOrderTotals(auth.companyId, [id]),
    findOpening(prisma, auth.companyId, "dealer", id),
  ]);
  return {
    ...present(row, balances, totals),
    opening: opening && { amount: opening.amount, date: opening.date },
  };
}

async function assertReferences(db: Db, companyId: string, inputs: DealerInput[]) {
  await assertMasters(
    db,
    companyId,
    inputs.flatMap((input) => [
      ["TERRITORY", input.territoryId],
      ["PRICE_LIST", input.priceListId],
    ]),
  );
  const executives = new Set(inputs.flatMap(({ salesExecutiveId: id }) => (id ? [id] : [])));
  if (executives.size === 0) return;
  const found = await db.membership.count({ where: { companyId, userId: { in: [...executives] } } });
  if (found !== executives.size) {
    throw new AppError(422, "VALIDATION_FAILED", "Not a user of this company");
  }
}

/** Adds dealers with their opening balances. Also used by the import, so it needs few round trips. */
export async function insertDealers(db: Db, auth: AuthContext, inputs: NewDealerInput[]) {
  const { companyId, userId, assignedOnly } = auth;
  await assertReferences(db, companyId, inputs);
  const dealers = (await withCodes(db, companyId, "dealer", inputs)).map((dealer) => ({
    ...dealer,
    id: randomUUID(),
    // Otherwise the person who adds a dealer could not see it.
    salesExecutiveId: dealer.salesExecutiveId ?? (assignedOnly ? userId : null),
  }));

  await db.dealer.createMany({
    data: dealers.map(({ openingBalance, openingDate, ...dealer }) => ({ ...dealer, companyId })),
  });
  await postOpenings(
    db,
    auth,
    "dealer",
    dealers.map(({ id, openingBalance, openingDate }) => ({
      id,
      amount: openingBalance,
      date: openingDate,
    })),
  );
  return dealers.map(({ id, code }) => ({ id, code }));
}

/** A dealer in words and plain text, for the audit log. */
async function describe(db: Db, auth: AuthContext, id: string) {
  const row = await repository.findDealer(db, auth, id);
  if (!row) throw notFound();
  const { id: _id, createdAt, territory, salesExecutive, priceList, creditLimit, ...rest } = row;
  return {
    ...rest,
    territory: territory?.name ?? null,
    salesExecutive: salesExecutive?.name ?? null,
    priceList: priceList?.name ?? null,
    creditLimit: moneyText(creditLimit),
  };
}

export async function createDealer(auth: AuthContext, input: NewDealerInput, meta: RequestMeta) {
  assertMayPost(auth, input.openingBalance);
  try {
    return await prisma.$transaction(async (tx) => {
      const [dealer] = await insertDealers(tx, auth, [input]);
      await auditChange(tx, auth, meta, {
        action: "dealer.create",
        targetType: "dealer",
        targetId: dealer!.id,
        after: {
          ...(await describe(tx, auth, dealer!.id)),
          openingBalance: moneyText(input.openingBalance),
        },
      });
      return dealer!;
    });
  } catch (error) {
    throw isUniqueViolation(error) ? codeTaken() : error;
  }
}

export async function updateDealer(
  auth: AuthContext,
  id: string,
  input: DealerInput,
  meta: RequestMeta,
) {
  const { companyId } = auth;
  try {
    await prisma.$transaction(async (tx) => {
      await repository.lockDealer(tx, companyId, id);
      const before = await describe(tx, auth, id);
      await assertReferences(tx, companyId, [input]);
      await tx.dealer.update({
        where: { companyId_id: { companyId, id } },
        data: { ...input, code: input.code ?? before.code },
      });
      // Read without the scope: someone may just have given the dealer to a colleague.
      const after = await describe(tx, { ...auth, assignedOnly: false }, id);
      await auditChange(tx, auth, meta, {
        action: "dealer.update",
        targetType: "dealer",
        targetId: id,
        before,
        after,
      });
    });
  } catch (error) {
    throw isUniqueViolation(error) ? codeTaken() : error;
  }
}

/** Only a dealer without any posting. Others are switched off, so their history stays. */
export async function deleteDealer(auth: AuthContext, id: string, meta: RequestMeta) {
  const { companyId } = auth;
  try {
    await prisma.$transaction(async (tx) => {
      const before = await describe(tx, auth, id);
      await tx.dealer.delete({ where: { companyId_id: { companyId, id } } });
      await auditChange(tx, auth, meta, {
        action: "dealer.delete",
        targetType: "dealer",
        targetId: id,
        before,
      });
    });
  } catch (error) {
    throw isForeignKeyViolation(error)
      ? new AppError(409, "IN_USE", "This dealer has been used")
      : error;
  }
}

export async function changeOpening(
  auth: AuthContext,
  id: string,
  input: OpeningInput,
  meta: RequestMeta,
) {
  await prisma.$transaction(async (tx) => {
    await repository.lockDealer(tx, auth.companyId, id);
    const dealer = await repository.findDealer(tx, auth, id);
    if (!dealer) throw notFound();
    const used = await tx.dealerAllocation.count({
      where: {
        companyId: auth.companyId,
        dealerId: id,
        voidedAt: null,
        OR: [{ source: "OPENING" }, { target: "OPENING" }],
      },
    });
    if (used > 0) throw new AppError(409, "HAS_ALLOCATIONS", "This balance is already settled in part");
    await setOpening(tx, auth, meta, { type: "dealer", id, name: dealer.name }, input);
  });
}

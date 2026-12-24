import { randomUUID } from "node:crypto";
import { AppError } from "../../lib/errors.js";
import { type Decimal, moneyText } from "../../lib/money.js";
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
import * as repository from "./dealers.repository.js";
import type { DealerInput, ListDealersQuery, NewDealerInput } from "./dealers.schema.js";

const codeTaken = () => new AppError(409, "CODE_TAKEN", "Another dealer has this code");
const notFound = () => new AppError(404, "NOT_FOUND", "Dealer not found");

const present = (row: repository.DealerRow, balances: Map<string, Decimal>) => ({
  ...row,
  creditLimit: moneyText(row.creditLimit),
  balance: moneyText(balances.get(row.id) ?? 0),
});

export async function listDealers(
  auth: AuthContext,
  query: ListDealersQuery,
  page?: { skip: number; take: number },
) {
  const { rows, total } = await repository.findDealers(auth, query, page);
  const ids = rows.map((row) => row.id);
  const balances = await partyBalances(prisma, auth.companyId, "dealer", ids);
  return { data: rows.map((row) => present(row, balances)), meta: pageMeta(query, total) };
}

export async function getDealer(auth: AuthContext, id: string) {
  const row = await repository.findDealer(prisma, auth, id);
  if (!row) throw notFound();
  const balances = await partyBalances(prisma, auth.companyId, "dealer", [id]);
  const opening = await findOpening(prisma, auth.companyId, "dealer", id);
  return {
    ...present(row, balances),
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

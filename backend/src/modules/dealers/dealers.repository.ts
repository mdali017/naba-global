import { Prisma } from "../../generated/prisma/client.js";
import { toSkipTake } from "../../lib/pagination.js";
import { type Db, prisma } from "../../lib/prisma.js";
import type { AuthContext } from "../auth/auth.repository.js";
import type { ListDealersQuery } from "./dealers.schema.js";

const named = { select: { id: true, name: true } } as const;

const dealerFields = {
  id: true,
  code: true,
  name: true,
  contactPerson: true,
  mobile: true,
  email: true,
  billingAddress: true,
  deliveryAddress: true,
  division: true,
  district: true,
  area: true,
  territory: named,
  bin: true,
  tin: true,
  salesExecutive: { select: { user: named } },
  priceList: named,
  creditMode: true,
  creditLimit: true,
  creditDays: true,
  isActive: true,
  createdAt: true,
} satisfies Prisma.DealerSelect;

type Row = Prisma.DealerGetPayload<{ select: typeof dealerFields }>;
const toDealer = ({ salesExecutive, ...row }: Row) => ({
  ...row,
  salesExecutive: salesExecutive?.user ?? null,
});
export type DealerRow = ReturnType<typeof toDealer>;

/**
 * Which dealers someone may see. Orders, invoices and payments use it as well, so a sales
 * executive never reaches another one's customers.
 */
export const dealerScope = ({ companyId, userId, assignedOnly }: AuthContext) =>
  ({
    companyId,
    ...(assignedOnly && {
      OR: [
        { salesExecutiveId: userId },
        { territory: { members: { some: { companyId, userId } } } },
      ],
    }),
  }) satisfies Prisma.DealerWhereInput;

/** The same rule for queries in SQL: AND the dealer in this column is one they may see. */
export const ownDealers = (
  { companyId, userId, assignedOnly }: AuthContext,
  column: Prisma.Sql,
) =>
  assignedOnly
    ? Prisma.sql`AND ${column} IN (
        SELECT own.id FROM erp.dealers own
        WHERE own.company_id = ${companyId}::uuid AND (own.sales_executive_id = ${userId}::uuid
          OR EXISTS (SELECT 1 FROM erp.membership_territories mt
            WHERE mt.company_id = own.company_id AND mt.territory_id = own.territory_id
              AND mt.user_id = ${userId}::uuid)))`
    : Prisma.empty;

export async function findDealers(
  auth: AuthContext,
  query: ListDealersQuery,
  page: { skip: number; take: number } = toSkipTake(query),
) {
  const { search, status, division, district, territoryId, salesExecutiveId, sort, order } = query;
  const contains = { contains: search, mode: "insensitive" } as const;
  const where: Prisma.DealerWhereInput = {
    AND: [
      dealerScope(auth),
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
    isActive: status && status === "active",
    division,
    district,
    territoryId,
    salesExecutiveId,
  };
  const [rows, total] = await Promise.all([
    prisma.dealer.findMany({
      where,
      select: dealerFields,
      orderBy: [{ [sort]: order }, { id: "asc" }],
      ...page,
    }),
    prisma.dealer.count({ where }),
  ]);
  return { rows: rows.map(toDealer), total };
}

export async function findDealer(db: Db, auth: AuthContext, id: string) {
  const row = await db.dealer.findFirst({
    where: { AND: [dealerScope(auth), { id }] },
    select: dealerFields,
  });
  return row && toDealer(row);
}

/** Active dealers for the forms that pick one, with the terms a new order starts with. */
export const findDealerOptions = (auth: AuthContext) =>
  prisma.dealer.findMany({
    where: { AND: [dealerScope(auth), { isActive: true }] },
    select: { id: true, code: true, name: true, creditMode: true, creditDays: true },
    orderBy: [{ name: "asc" }, { code: "asc" }],
  });

/** Changes of one dealer wait for each other, and so does everything that changes what they owe. */
export async function lockDealer(db: Db, companyId: string, id: string) {
  await db.$queryRaw`
    SELECT id FROM erp.dealers
    WHERE company_id = ${companyId}::uuid AND id = ${id}::uuid FOR NO KEY UPDATE`;
}

/** People a dealer can be assigned to. */
export async function findExecutives(companyId: string) {
  const rows = await prisma.membership.findMany({
    where: { companyId, isActive: true },
    select: { user: named },
    orderBy: { user: { name: "asc" } },
  });
  return rows.map((row) => row.user);
}

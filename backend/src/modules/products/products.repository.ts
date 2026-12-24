import type { Prisma } from "../../generated/prisma/client.js";
import type { ItemType } from "../../generated/prisma/enums.js";
import { toSkipTake } from "../../lib/pagination.js";
import { type Db, prisma } from "../../lib/prisma.js";
import type { ListProductsQuery } from "./products.schema.js";

const named = { select: { id: true, name: true } } as const;

const listFields = {
  id: true,
  sku: true,
  name: true,
  type: true,
  category: named,
  brand: named,
  size: named,
  shade: named,
  unit: named,
  defaultCost: true,
  dealerPrice: true,
  mrp: true,
  minStock: true,
  taxCode: true,
  imageId: true,
  isActive: true,
  createdAt: true,
} satisfies Prisma.ItemSelect;

export type ItemRow = Prisma.ItemGetPayload<{ select: typeof listFields }>;

export async function findItems(
  companyId: string,
  query: ListProductsQuery,
  types: ItemType[],
  page: { skip: number; take: number } = toSkipTake(query),
) {
  const { search, type, categoryId, brandId, status, sort, order } = query;
  const contains = { contains: search, mode: "insensitive" } as const;
  const where: Prisma.ItemWhereInput = {
    companyId,
    type: { in: type ? types.filter((item) => item === type) : types },
    categoryId,
    brandId,
    isActive: status && status === "active",
    OR: search ? [{ sku: contains }, { name: contains }] : undefined,
  };
  const [rows, total] = await Promise.all([
    prisma.item.findMany({
      where,
      select: listFields,
      orderBy: [{ [sort]: order }, { id: "asc" }],
      ...page,
    }),
    prisma.item.count({ where }),
  ]);
  return { rows, total };
}

export const findItem = (db: Db, companyId: string, id: string) =>
  db.item.findFirst({
    where: { companyId, id },
    select: {
      ...listFields,
      units: { select: { unitId: true, factor: true, unit: named } },
      listPrices: { select: { listId: true, price: true, list: named } },
    },
  });

/** Makes a second change of the same item wait. */
export async function lockItem(db: Db, companyId: string, id: string) {
  await db.$queryRaw`
    SELECT id FROM erp.items
    WHERE company_id = ${companyId}::uuid AND id = ${id}::uuid FOR NO KEY UPDATE`;
}

export const hasMoved = async (db: Db, companyId: string, itemId: string) =>
  (await db.stockMovement.count({ where: { companyId, itemId }, take: 1 })) > 0;

export async function findSkus(db: Db, companyId: string, skus: string[]) {
  const rows = await db.$queryRaw<{ sku: string }[]>`
    SELECT sku FROM erp.items
    WHERE company_id = ${companyId}::uuid AND lower(sku) = ANY(${skus.map((sku) => sku.toLowerCase())})`;
  return rows.map((row) => row.sku);
}

export const findPrices = (companyId: string, itemId: string, withCost: boolean) =>
  prisma.itemPrice.findMany({
    where: { companyId, itemId, kind: withCost ? undefined : { not: "COST" } },
    select: { id: true, kind: true, price: true, createdAt: true, user: { select: { name: true } } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 200,
  });

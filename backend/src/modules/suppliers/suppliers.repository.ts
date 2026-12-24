import type { Prisma } from "../../generated/prisma/client.js";
import { toSkipTake } from "../../lib/pagination.js";
import { type Db, prisma } from "../../lib/prisma.js";
import type { ListSuppliersQuery } from "./suppliers.schema.js";

const supplierFields = {
  id: true,
  code: true,
  name: true,
  contactPerson: true,
  mobile: true,
  email: true,
  address: true,
  bin: true,
  paymentDays: true,
  bankDetails: true,
  isActive: true,
  createdAt: true,
} satisfies Prisma.SupplierSelect;

export async function findSuppliers(
  companyId: string,
  query: ListSuppliersQuery,
  page: { skip: number; take: number } = toSkipTake(query),
) {
  const { search, status, sort, order } = query;
  const contains = { contains: search, mode: "insensitive" } as const;
  const where: Prisma.SupplierWhereInput = {
    companyId,
    isActive: status && status === "active",
    OR: search
      ? [
          { code: contains },
          { name: contains },
          { contactPerson: contains },
          { mobile: contains },
        ]
      : undefined,
  };
  const [rows, total] = await Promise.all([
    prisma.supplier.findMany({
      where,
      select: supplierFields,
      orderBy: [{ [sort]: order }, { id: "asc" }],
      ...page,
    }),
    prisma.supplier.count({ where }),
  ]);
  return { rows, total };
}

export const findSupplierOptions = (companyId: string) =>
  prisma.supplier.findMany({
    where: { companyId, isActive: true },
    select: { id: true, code: true, name: true, paymentDays: true },
    orderBy: [{ name: "asc" }, { code: "asc" }],
  });

export const findSupplier = (db: Db, companyId: string, id: string) =>
  db.supplier.findFirst({ where: { companyId, id }, select: supplierFields });

/** Changes of one supplier wait for each other. */
export async function lockSupplier(db: Db, companyId: string, id: string) {
  await db.$queryRaw`
    SELECT id FROM erp.suppliers
    WHERE company_id = ${companyId}::uuid AND id = ${id}::uuid FOR NO KEY UPDATE`;
}

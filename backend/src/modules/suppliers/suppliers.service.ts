import { randomUUID } from "node:crypto";
import { AppError } from "../../lib/errors.js";
import { moneyText } from "../../lib/money.js";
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
import * as repository from "./suppliers.repository.js";
import type {
  ListSuppliersQuery,
  NewSupplierInput,
  SupplierInput,
} from "./suppliers.schema.js";

const codeTaken = () => new AppError(409, "CODE_TAKEN", "Another supplier has this code");
const notFound = () => new AppError(404, "NOT_FOUND", "Supplier not found");

export async function listSuppliers(
  auth: AuthContext,
  query: ListSuppliersQuery,
  page?: { skip: number; take: number },
) {
  const { rows, total } = await repository.findSuppliers(auth.companyId, query, page);
  const ids = rows.map((row) => row.id);
  const balances = await partyBalances(prisma, auth.companyId, "supplier", ids);
  return {
    data: rows.map((row) => ({ ...row, balance: moneyText(balances.get(row.id) ?? 0) })),
    meta: pageMeta(query, total),
  };
}

export async function getSupplier({ companyId }: AuthContext, id: string) {
  const row = await repository.findSupplier(prisma, companyId, id);
  if (!row) throw notFound();
  const balances = await partyBalances(prisma, companyId, "supplier", [id]);
  const opening = await findOpening(prisma, companyId, "supplier", id);
  return {
    ...row,
    balance: moneyText(balances.get(id) ?? 0),
    opening: opening && { amount: opening.amount, date: opening.date },
  };
}

/** Adds suppliers with their opening balances. Also used by the import. */
export async function insertSuppliers(db: Db, auth: AuthContext, inputs: NewSupplierInput[]) {
  const { companyId } = auth;
  const suppliers = (await withCodes(db, companyId, "supplier", inputs)).map((supplier) => ({
    ...supplier,
    id: randomUUID(),
  }));
  await db.supplier.createMany({
    data: suppliers.map(({ openingBalance, openingDate, ...supplier }) => ({
      ...supplier,
      companyId,
    })),
  });
  await postOpenings(
    db,
    auth,
    "supplier",
    suppliers.map(({ id, openingBalance, openingDate }) => ({
      id,
      amount: openingBalance,
      date: openingDate,
    })),
  );
  return suppliers.map(({ id, code }) => ({ id, code }));
}

/** A supplier in plain text, for the audit log. */
async function describe(db: Db, companyId: string, id: string) {
  const row = await repository.findSupplier(db, companyId, id);
  if (!row) throw notFound();
  const { id: _id, createdAt, ...rest } = row;
  return rest;
}

export async function createSupplier(
  auth: AuthContext,
  input: NewSupplierInput,
  meta: RequestMeta,
) {
  assertMayPost(auth, input.openingBalance);
  try {
    return await prisma.$transaction(async (tx) => {
      const [supplier] = await insertSuppliers(tx, auth, [input]);
      await auditChange(tx, auth, meta, {
        action: "supplier.create",
        targetType: "supplier",
        targetId: supplier!.id,
        after: {
          ...(await describe(tx, auth.companyId, supplier!.id)),
          openingBalance: moneyText(input.openingBalance),
        },
      });
      return supplier!;
    });
  } catch (error) {
    throw isUniqueViolation(error) ? codeTaken() : error;
  }
}

export async function updateSupplier(
  auth: AuthContext,
  id: string,
  input: SupplierInput,
  meta: RequestMeta,
) {
  const { companyId } = auth;
  try {
    await prisma.$transaction(async (tx) => {
      await repository.lockSupplier(tx, companyId, id);
      const before = await describe(tx, companyId, id);
      await tx.supplier.update({
        where: { companyId_id: { companyId, id } },
        data: { ...input, code: input.code ?? before.code },
      });
      await auditChange(tx, auth, meta, {
        action: "supplier.update",
        targetType: "supplier",
        targetId: id,
        before,
        after: await describe(tx, companyId, id),
      });
    });
  } catch (error) {
    throw isUniqueViolation(error) ? codeTaken() : error;
  }
}

/** Only a supplier without any posting. Others are switched off, so their history stays. */
export async function deleteSupplier(auth: AuthContext, id: string, meta: RequestMeta) {
  const { companyId } = auth;
  try {
    await prisma.$transaction(async (tx) => {
      const before = await describe(tx, companyId, id);
      await tx.supplier.delete({ where: { companyId_id: { companyId, id } } });
      await auditChange(tx, auth, meta, {
        action: "supplier.delete",
        targetType: "supplier",
        targetId: id,
        before,
      });
    });
  } catch (error) {
    throw isForeignKeyViolation(error)
      ? new AppError(409, "IN_USE", "This supplier has been used")
      : error;
  }
}

export async function changeOpening(
  auth: AuthContext,
  id: string,
  input: OpeningInput,
  meta: RequestMeta,
) {
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    await repository.lockSupplier(tx, companyId, id);
    const supplier = await repository.findSupplier(tx, companyId, id);
    if (!supplier) throw notFound();
    const used = await tx.supplierAllocation.count({
      where: { companyId, billId: null, payment: { supplierId: id, status: "POSTED" } },
    });
    if (used > 0) throw new AppError(409, "HAS_ALLOCATIONS", "This balance is already settled in part");
    await setOpening(tx, auth, meta, { type: "supplier", id, name: supplier.name }, input);
  });
}

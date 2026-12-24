import type { DocumentType } from "../config/documents.js";
import { AppError } from "../lib/errors.js";
import { type Db, isUniqueViolation, prisma } from "../lib/prisma.js";
import { auditChange, type RequestMeta } from "./audit.service.js";
import type { Actor } from "./ledger.service.js";
import { takeNumber } from "./sequence.service.js";

/** Documents with a number and a status. Table names only ever come from this list. */
const tables = {
  purchaseOrder: "purchase_orders",
  goodsReceipt: "goods_receipts",
  purchaseReturn: "purchase_returns",
  supplierBill: "supplier_bills",
  supplierPayment: "supplier_payments",
  stockAdjustment: "stock_adjustments",
  production: "productions",
  order: "sales_orders",
  challan: "deliveries",
  creditNote: "sales_returns",
  receipt: "dealer_payments",
  dealerRefund: "dealer_refunds",
  commission: "commissions",
  voucher: "vouchers",
  salary: "salaries",
  salaryPayment: "salary_payments",
} as const satisfies Partial<Record<DocumentType, string>>;

export type DocumentKind = keyof typeof tables;

export const documentNotFound = () => new AppError(404, "NOT_FOUND", "Document not found");

export async function findDocument(db: Db, kind: DocumentKind, companyId: string, id: string) {
  const [row] = await db.$queryRawUnsafe<{ id: string; number: string; status: string }[]>(
    `SELECT id::text, number, status::text FROM erp.${tables[kind]}
     WHERE company_id = $1::uuid AND id = $2::uuid`,
    companyId,
    id,
  );
  return row;
}

/** Everyone else who wants to change this document waits until we are done. */
export async function lockDocument(
  db: Db,
  kind: DocumentKind,
  companyId: string,
  id: string,
  ...allowed: string[]
) {
  const [row] = await db.$queryRawUnsafe<{ number: string; status: string }[]>(
    `SELECT number, status::text FROM erp.${tables[kind]}
     WHERE company_id = $1::uuid AND id = $2::uuid FOR UPDATE`,
    companyId,
    id,
  );
  if (!row) throw documentNotFound();
  if (!allowed.includes(row.status)) {
    throw new AppError(409, "WRONG_STATUS", `Not possible while it is ${row.status}`, {
      status: row.status,
    });
  }
  return row;
}

/**
 * Saves a new document under the id that the app made for it. When the app did not hear back and
 * sends it again, it gets the first one.
 */
export async function createOnce(
  kind: DocumentKind,
  actor: Actor,
  meta: RequestMeta,
  id: string,
  create: (tx: Db, number: string) => Promise<object>,
) {
  const { companyId } = actor;
  const earlier = await findDocument(prisma, kind, companyId, id);
  if (earlier) return { id, number: earlier.number };
  try {
    return await prisma.$transaction(async (tx) => {
      const number = await takeNumber(tx, companyId, kind);
      const after = await create(tx, number);
      await auditChange(tx, actor, meta, {
        action: `${kind}.create`,
        targetType: kind,
        targetId: id,
        after: { name: number, ...after },
      });
      return { id, number };
    });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const same = await findDocument(prisma, kind, companyId, id);
    if (same) return { id, number: same.number };
    throw error;
  }
}

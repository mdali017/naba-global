import { stockAccounts } from "../../config/accounts.js";
import { fromDate, today, toDate } from "../../lib/dates.js";
import { AppError } from "../../lib/errors.js";
import { Decimal, moneyText } from "../../lib/money.js";
import { type Db, prisma } from "../../lib/prisma.js";
import { auditChange, type RequestMeta } from "../../services/audit.service.js";
import { ensureProfile } from "../../services/ledger.service.js";
import type { AuthContext } from "../auth/auth.repository.js";
import type { CloseInput } from "./accounts.schema.js";

export type BookCheck = {
  key: "balance" | "stock" | "dealers" | "suppliers" | "employees";
  /** What the books say, and what the lists behind them add up to. */
  books: string;
  lists: string;
  agrees: boolean;
};

/** Do the books agree with stock, dealers and suppliers? They always should. */
export async function checkBooks(db: Db, companyId: string): Promise<BookCheck[]> {
  const stockKeys = Object.values(stockAccounts) as string[];
  const [sums] = await db.$queryRaw<
    Record<"debit" | "credit" | "stock" | "dealers" | "suppliers" | "employees", string>[]
  >`
    SELECT coalesce(sum(l.debit), 0)::text AS debit, coalesce(sum(l.credit), 0)::text AS credit,
      coalesce(sum(l.debit - l.credit) FILTER (WHERE a.system_key = ANY(${stockKeys})), 0)::text AS stock,
      coalesce(sum(l.debit - l.credit) FILTER
        (WHERE a.system_key IN ('receivables', 'dealerAdvances')), 0)::text AS dealers,
      coalesce(sum(l.credit - l.debit) FILTER
        (WHERE a.system_key IN ('payables', 'supplierAdvances')), 0)::text AS suppliers,
      coalesce(sum(l.credit - l.debit) FILTER
        (WHERE a.system_key IN ('salariesPayable', 'employeeAdvances')), 0)::text AS employees
    FROM erp.journal_lines l
    JOIN erp.accounts a ON a.company_id = l.company_id AND a.id = l.account_id
    WHERE l.company_id = ${companyId}::uuid`;
  const [lists] = await db.$queryRaw<
    Record<"stock" | "dealers" | "suppliers" | "employees", string>[]
  >`
    SELECT
      (SELECT coalesce(sum(value), 0) FROM erp.stock_balances
        WHERE company_id = ${companyId}::uuid)::text AS stock,
      ((SELECT coalesce(sum(open), 0) FROM erp.dealer_debts WHERE company_id = ${companyId}::uuid)
        - (SELECT coalesce(sum(open), 0) FROM erp.dealer_credits
            WHERE company_id = ${companyId}::uuid))::text AS dealers,
      ((SELECT coalesce(sum(net_amount + tax_amount), 0) FROM erp.supplier_bills
          WHERE company_id = ${companyId}::uuid AND status = 'POSTED')
        - (SELECT coalesce(sum(net_amount + tax_amount), 0) FROM erp.purchase_returns
            WHERE company_id = ${companyId}::uuid AND status = 'POSTED' AND bill_id IS NOT NULL)
        - (SELECT coalesce(sum(amount), 0) FROM erp.supplier_payments
            WHERE company_id = ${companyId}::uuid AND status = 'POSTED')
        + (SELECT coalesce(sum(l.credit - l.debit), 0) FROM erp.journal_lines l
            JOIN erp.journal_entries e ON e.company_id = l.company_id AND e.id = l.entry_id
            WHERE l.company_id = ${companyId}::uuid AND e.source_type = 'supplier'
              AND l.supplier_id IS NOT NULL))::text AS suppliers,
      ((SELECT coalesce(sum(payable - deduction), 0) FROM erp.salaries
          WHERE company_id = ${companyId}::uuid AND status = 'POSTED')
        - (SELECT coalesce(sum(amount), 0) FROM erp.salary_payments
            WHERE company_id = ${companyId}::uuid AND status = 'POSTED'))::text AS employees`;
  const compare = (key: BookCheck["key"], books: string, list: string): BookCheck => ({
    key,
    books: moneyText(books),
    lists: moneyText(list),
    agrees: new Decimal(books).equals(list),
  });
  return [
    compare("balance", sums!.debit, sums!.credit),
    compare("stock", sums!.stock, lists!.stock),
    compare("dealers", sums!.dealers, lists!.dealers),
    compare("suppliers", sums!.suppliers, lists!.suppliers),
    compare("employees", sums!.employees, lists!.employees),
  ];
}

/** Documents of a period that someone still has to finish. They cannot be posted once it is closed. */
async function countWaiting(companyId: string, through: string) {
  const where = {
    companyId,
    date: { lte: toDate(through) },
    status: { in: ["DRAFT", "PENDING"] as ("DRAFT" | "PENDING")[] },
  };
  const counts = [
    await prisma.voucher.count({ where }),
    await prisma.goodsReceipt.count({ where }),
    await prisma.supplierBill.count({ where }),
    await prisma.supplierPayment.count({ where }),
    await prisma.purchaseReturn.count({ where }),
    await prisma.production.count({ where }),
    await prisma.stockAdjustment.count({ where }),
    await prisma.delivery.count({ where }),
    await prisma.salesReturn.count({ where }),
    await prisma.dealerRefund.count({ where }),
  ];
  return counts.reduce((total, count) => total + count, 0);
}

export async function getClosing({ companyId }: AuthContext) {
  const profile = await prisma.companyProfile.findUnique({
    where: { companyId },
    select: { booksClosedThrough: true },
  });
  // The last day of the month before this one is what is usually closed next.
  const monthStart = `${today().slice(0, 7)}-01`;
  const next = fromDate(new Date(toDate(monthStart).getTime() - 86_400_000));
  return {
    closedThrough: profile?.booksClosedThrough ? fromDate(profile.booksClosedThrough) : null,
    next,
    waiting: await countWaiting(companyId, next),
    checks: await checkBooks(prisma, companyId),
  };
}

/** Nothing can be posted on or before the closed day. Opening it again needs a reason too. */
export async function closeBooks(
  auth: AuthContext,
  { through, reason }: CloseInput,
  meta: RequestMeta,
) {
  const { companyId } = auth;
  if (through && through >= today()) {
    throw new AppError(422, "VALIDATION_FAILED", "Only days that are over can be closed");
  }
  await prisma.$transaction(async (tx) => {
    await ensureProfile(tx, companyId);
    // Postings hold this row while they run, so none slips into a period that is being closed.
    const [row] = await tx.$queryRaw<{ closed: Date | null }[]>`
      SELECT books_closed_through AS closed FROM erp.company_profiles
      WHERE company_id = ${companyId}::uuid FOR UPDATE`;
    const before = row?.closed ? fromDate(row.closed) : null;
    if (through && (!before || through > before)) {
      const wrong = (await checkBooks(tx, companyId)).filter((check) => !check.agrees);
      if (wrong.length > 0) {
        throw new AppError(409, "BOOKS_DISAGREE", "The books do not agree with the lists", {
          checks: wrong.map((check) => check.key),
        });
      }
    }
    await tx.companyProfile.update({
      where: { companyId },
      data: { booksClosedThrough: through && toDate(through) },
    });
    await auditChange(tx, auth, meta, {
      action: through && (!before || through > before) ? "account.close" : "account.reopen",
      targetType: "company",
      targetId: companyId,
      before: { closedThrough: before },
      after: { closedThrough: through },
      reason,
    });
  });
}

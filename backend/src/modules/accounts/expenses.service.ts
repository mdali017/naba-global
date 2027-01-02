import { z } from "zod";
import { fromDate, toDate } from "../../lib/dates.js";
import { AppError } from "../../lib/errors.js";
import { Decimal, moneyText } from "../../lib/money.js";
import { prisma } from "../../lib/prisma.js";
import { newId, optionalText, pastDaySchema } from "../../lib/schemas.js";
import type { RequestMeta } from "../../services/audit.service.js";
import { createOnce } from "../../services/document.service.js";
import { ensureAccounts, postJournal } from "../../services/ledger.service.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { groupOf, ownAccounts } from "./account-groups.js";

const defaultExpenseCategories = [
  { code: "6200", name: "Office rent" },
  { code: "6201", name: "Office party" },
  { code: "6202", name: "Utilities & electricity" },
  { code: "6203", name: "Internet & mobile" },
  { code: "6204", name: "Snacks & refreshments" },
  { code: "6205", name: "Conveyance & travel" },
  { code: "6206", name: "Marketing & promotion" },
] as const;

export const quickExpenseSchema = z.object({
  id: newId,
  date: pastDaySchema,
  categoryAccountId: z.uuid(),
  accountId: z.uuid(),
  amount: z
    .string()
    .trim()
    .refine((value) => {
      try {
        const d = new Decimal(value);
        return d.isFinite() && d.gt(0);
      } catch {
        return false;
      }
    }, "Must be greater than zero"),
  title: z.string().trim().min(2).max(150),
  reference: optionalText(100),
  note: optionalText(1000),
});
export type QuickExpenseInput = z.infer<typeof quickExpenseSchema>;

export const quickCategorySchema = z.object({
  name: z.string().trim().min(2).max(80),
});
export type QuickCategoryInput = z.infer<typeof quickCategorySchema>;

/**
 * Ensures common office expense categories exist once for a company (only seeds when
 * the company has no custom 6200-6799 accounts yet, so renamed/disabled defaults never come back).
 */
export async function listExpenseCategories({ companyId }: AuthContext) {
  await prisma.$transaction(async (tx) => {
    await ensureAccounts(tx, companyId);
    const customCount = await tx.account.count({
      where: {
        companyId,
        type: "EXPENSE",
        systemKey: null,
        code: { gte: String(ownAccounts.expense.from), lte: String(ownAccounts.expense.to) },
      },
    });
    if (customCount === 0) {
      const existingNames = new Set(
        (
          await tx.account.findMany({
            where: { companyId },
            select: { name: true },
          })
        ).map((row) => row.name.toLowerCase()),
      );
      const toCreate = defaultExpenseCategories
        .filter((cat) => !existingNames.has(cat.name.toLowerCase()))
        .map((cat) => ({
          companyId,
          code: cat.code,
          name: cat.name,
          type: "EXPENSE" as const,
        }));
      if (toCreate.length > 0) {
        await tx.account.createMany({ data: toCreate, skipDuplicates: true });
      }
    }
  });

  const rows = await prisma.account.findMany({
    where: { companyId, isActive: true, type: "EXPENSE" },
    select: { id: true, code: true, name: true, systemKey: true, type: true, moneyKind: true },
    orderBy: { code: "asc" },
  });
  return rows
    .filter((row) => groupOf(row) === "expense")
    .map(({ id, code, name, systemKey }) => ({ id, code, name, systemKey }));
}

export async function createExpenseCategory(
  auth: AuthContext,
  { name }: QuickCategoryInput,
  _meta: RequestMeta,
) {
  const { companyId } = auth;
  return prisma.$transaction(async (tx) => {
    await ensureAccounts(tx, companyId);
    const same = await tx.account.count({
      where: { companyId, name: { equals: name, mode: "insensitive" } },
    });
    if (same > 0) throw new AppError(409, "NAME_TAKEN", "Another account has this name");
    const last = await tx.account.findFirst({
      where: {
        companyId,
        code: { gte: String(ownAccounts.expense.from), lte: String(ownAccounts.expense.to) },
      },
      select: { code: true },
      orderBy: { code: "desc" },
    });
    const code = last ? Number(last.code) + 1 : ownAccounts.expense.from;
    if (code > ownAccounts.expense.to) {
      throw new AppError(409, "CONFLICT", "No free account code left");
    }
    const created = await tx.account.create({
      data: { companyId, code: String(code), name, type: "EXPENSE" },
      select: { id: true, code: true, name: true, systemKey: true },
    });
    return created;
  });
}

/**
 * One-click office/operating expense entry: creates and immediately posts a standard EXPENSE
 * voucher + journal line (DR expense category / CR cash or bank). No approval needed.
 * Blocks control accounts such as Salaries or Cost of Sales to prevent double counting.
 */
export function createQuickExpense(
  auth: AuthContext,
  input: QuickExpenseInput,
  meta: RequestMeta,
) {
  const { companyId, userId } = auth;
  const amount = moneyText(new Decimal(input.amount));
  return createOnce("voucher", auth, meta, input.id, async (tx, number) => {
    await ensureAccounts(tx, companyId);
    const [moneyAcc, categoryAcc] = await Promise.all([
      tx.account.findFirst({
        where: { companyId, id: input.accountId, isActive: true },
        select: { id: true, type: true, systemKey: true, moneyKind: true },
      }),
      tx.account.findFirst({
        where: { companyId, id: input.categoryAccountId, isActive: true },
        select: { id: true, name: true, type: true, systemKey: true, moneyKind: true },
      }),
    ]);
    if (!moneyAcc || groupOf(moneyAcc) !== "money") {
      throw new AppError(422, "VALIDATION_FAILED", "Choose a valid cash or bank account");
    }
    if (!categoryAcc || groupOf(categoryAcc) !== "expense") {
      throw new AppError(422, "VALIDATION_FAILED", "Choose a valid expense category");
    }

    await tx.voucher.create({
      data: {
        id: input.id,
        companyId,
        number,
        type: "EXPENSE",
        date: toDate(input.date),
        title: input.title,
        reference: input.reference ?? null,
        note: input.note ?? null,
        amount,
        status: "POSTED",
        createdBy: userId,
        approvedBy: userId,
      },
    });
    await tx.voucherLine.createMany({
      data: [
        { companyId, voucherId: input.id, position: 0, accountId: categoryAcc.id, debit: amount, credit: "0" },
        { companyId, voucherId: input.id, position: 1, accountId: moneyAcc.id, debit: "0", credit: amount },
      ],
    });
    await postJournal(tx, auth, {
      date: fromDate(toDate(input.date)),
      sourceType: "voucher",
      sourceId: input.id,
      sourceNumber: number,
      event: "post",
      description: input.title,
      lines: [
        { accountId: categoryAcc.id, debit: new Decimal(amount) },
        { accountId: moneyAcc.id, credit: new Decimal(amount) },
      ],
    });
    return { type: "EXPENSE", category: categoryAcc.name, date: input.date, title: input.title, amount };
  });
}

import { fromDate, toDate } from "../../lib/dates.js";
import { AppError } from "../../lib/errors.js";
import { moneyText } from "../../lib/money.js";
import { type Db, isForeignKeyViolation, isUniqueViolation, prisma } from "../../lib/prisma.js";
import { auditChange, type RequestMeta } from "../../services/audit.service.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { assertMasters } from "../masters/masters.service.js";
import type {
  CommissionRuleInput,
  DiscountRuleInput,
  SalesSettingsInput,
  TaxRateInput,
} from "./pricing.schema.js";

const notFound = () => new AppError(404, "NOT_FOUND", "Rule not found");

const settingFields = {
  vatEnabled: true,
  pricesIncludeVat: true,
  discountEnabled: true,
  maxDiscount: true,
  commissionEnabled: true,
  blockOverdue: true,
} as const;

/** VAT, discounts and commissions are off until the company switches them on. */
export async function getSalesSettings(db: Db, companyId: string) {
  const row = await db.salesSettings.findUnique({ where: { companyId }, select: settingFields });
  return row
    ? { ...row, maxDiscount: moneyText(row.maxDiscount) }
    : {
        vatEnabled: false,
        pricesIncludeVat: false,
        discountEnabled: false,
        maxDiscount: "0.00",
        commissionEnabled: false,
        blockOverdue: true,
      };
}

export async function updateSalesSettings(
  auth: AuthContext,
  input: SalesSettingsInput,
  meta: RequestMeta,
) {
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    const before = await getSalesSettings(tx, companyId);
    await tx.salesSettings.upsert({
      where: { companyId },
      create: { companyId, ...input },
      update: input,
    });
    await auditChange(tx, auth, meta, {
      action: "pricing.settings",
      targetType: "company",
      targetId: companyId,
      before,
      after: { ...input, maxDiscount: moneyText(input.maxDiscount) },
    });
  });
}

export async function listTaxRates(companyId: string) {
  const rows = await prisma.taxRate.findMany({
    where: { companyId },
    select: { id: true, code: true, name: true, hsCode: true, rate: true, effectiveFrom: true },
    orderBy: [{ code: "asc" }, { effectiveFrom: "desc" }],
  });
  return rows.map((row) => ({
    ...row,
    rate: moneyText(row.rate),
    effectiveFrom: fromDate(row.effectiveFrom),
  }));
}

/** The rate of each code on a day. */
export async function taxRatesOn(db: Db, companyId: string, date: string) {
  const rows = await db.taxRate.findMany({
    where: { companyId, effectiveFrom: { lte: toDate(date) } },
    select: { code: true, rate: true },
    orderBy: { effectiveFrom: "asc" },
  });
  // Later rows replace earlier ones.
  return new Map(rows.map((row) => [row.code, row.rate]));
}

export async function createTaxRate(auth: AuthContext, input: TaxRateInput, meta: RequestMeta) {
  const { companyId } = auth;
  try {
    return await prisma.$transaction(async (tx) => {
      const { id } = await tx.taxRate.create({
        data: { ...input, companyId, effectiveFrom: toDate(input.effectiveFrom) },
        select: { id: true },
      });
      await auditChange(tx, auth, meta, {
        action: "pricing.tax_add",
        targetType: "taxRate",
        targetId: id,
        after: { ...input },
      });
      return { id };
    });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    throw new AppError(409, "CODE_TAKEN", "This code already has a rate from that day");
  }
}

/** Only a rate that no order was priced with. A new rate is added, not changed. */
export async function deleteTaxRate(auth: AuthContext, id: string, meta: RequestMeta) {
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    const rate = await tx.taxRate.findFirst({ where: { companyId, id } });
    if (!rate) throw notFound();
    const used = await tx.salesOrderLine.count({
      where: { companyId, taxCode: rate.code, order: { date: { gte: rate.effectiveFrom } } },
    });
    if (used > 0) throw new AppError(409, "IN_USE", "Orders were made with this rate");
    await tx.taxRate.delete({ where: { id } });
    await auditChange(tx, auth, meta, {
      action: "pricing.tax_remove",
      targetType: "taxRate",
      targetId: id,
      before: {
        code: rate.code,
        name: rate.name,
        rate: moneyText(rate.rate),
        effectiveFrom: fromDate(rate.effectiveFrom),
      },
    });
  });
}

const named = { select: { id: true, name: true } } as const;

export async function listDiscountRules(companyId: string) {
  const rows = await prisma.discountRule.findMany({
    where: { companyId },
    include: { item: { select: { id: true, name: true, sku: true } }, category: named, dealer: named },
    orderBy: [{ priority: "asc" }, { createdAt: "asc" }],
  });
  return rows.map(({ companyId: _company, createdAt: _made, updatedAt: _changed, ...rule }) => ({
    ...rule,
    value: moneyText(rule.value),
    minAmount: moneyText(rule.minAmount),
    maxAmount: rule.maxAmount && moneyText(rule.maxAmount),
    startsOn: fromDate(rule.startsOn),
    endsOn: rule.endsOn && fromDate(rule.endsOn),
  }));
}

/** Rules that can count for a dealer on a day, the most important first. */
export const discountRulesFor = (db: Db, companyId: string, dealerId: string, date: string) =>
  db.discountRule.findMany({
    where: {
      companyId,
      isActive: true,
      startsOn: { lte: toDate(date) },
      AND: [
        { OR: [{ endsOn: null }, { endsOn: { gte: toDate(date) } }] },
        { OR: [{ dealerId: null }, { dealerId }] },
      ],
    },
    orderBy: [{ priority: "asc" }, { createdAt: "asc" }],
  });

export async function listCommissionRules(companyId: string) {
  const rows = await prisma.commissionRule.findMany({
    where: { companyId },
    include: { dealer: named },
    orderBy: { createdAt: "asc" },
  });
  return rows.map(({ companyId: _company, createdAt: _made, updatedAt: _changed, ...rule }) => ({
    ...rule,
    value: moneyText(rule.value),
    minAmount: moneyText(rule.minAmount),
    startsOn: fromDate(rule.startsOn),
    endsOn: rule.endsOn && fromDate(rule.endsOn),
  }));
}

const toDays = (rule: { startsOn: string; endsOn: string | null }) => ({
  startsOn: toDate(rule.startsOn),
  endsOn: rule.endsOn && toDate(rule.endsOn),
});

/** Both kinds of rules are kept the same way. Without an id a new one is made. */
async function saveRule(
  auth: AuthContext,
  meta: RequestMeta,
  kind: "discount" | "commission",
  id: string | undefined,
  name: string,
  save: (tx: Db) => Promise<{ id: string } | null>,
  after: object,
) {
  try {
    return await prisma.$transaction(async (tx) => {
      const saved = await save(tx);
      if (!saved) throw notFound();
      await auditChange(tx, auth, meta, {
        action: `pricing.${kind}_${id ? "change" : "add"}`,
        targetType: `${kind}Rule`,
        targetId: saved.id,
        after: { name, ...after },
      });
      return { id: saved.id };
    });
  } catch (error) {
    if (!isForeignKeyViolation(error)) throw error;
    throw new AppError(422, "VALIDATION_FAILED", "Unknown item or dealer");
  }
}

export const saveDiscountRule = (
  auth: AuthContext,
  id: string | undefined,
  input: DiscountRuleInput,
  meta: RequestMeta,
) =>
  saveRule(
    auth,
    meta,
    "discount",
    id,
    input.name,
    async (tx) => {
      const { companyId } = auth;
      await assertMasters(tx, companyId, [["CATEGORY", input.categoryId]]);
      const data = { ...input, ...toDays(input) };
      if (!id) return tx.discountRule.create({ data: { ...data, companyId } });
      const { count } = await tx.discountRule.updateMany({ where: { companyId, id }, data });
      return count ? { id } : null;
    },
    input,
  );

/**
 * A commission rule that was used already keeps its terms: other terms are a new rule, so what was
 * worked out before stays right.
 */
export const saveCommissionRule = (
  auth: AuthContext,
  id: string | undefined,
  input: CommissionRuleInput,
  meta: RequestMeta,
) =>
  saveRule(
    auth,
    meta,
    "commission",
    id,
    input.name,
    async (tx) => {
      const { companyId } = auth;
      const data = { ...input, ...toDays(input) };
      if (!id) return tx.commissionRule.create({ data: { ...data, companyId } });
      const before = await tx.commissionRule.findFirst({ where: { companyId, id } });
      if (!before) return null;
      const same =
        before.dealerId === input.dealerId &&
        before.period === input.period &&
        before.basis === input.basis &&
        before.kind === input.kind &&
        before.value.equals(input.value) &&
        before.minAmount.equals(input.minAmount) &&
        fromDate(before.startsOn) === input.startsOn;
      if (!same && (await tx.commission.count({ where: { companyId, ruleId: id } })) > 0) {
        throw new AppError(409, "IN_USE", "Commissions were worked out with this rule");
      }
      return tx.commissionRule.update({ where: { companyId_id: { companyId, id } }, data });
    },
    input,
  );

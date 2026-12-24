import { z } from "zod";
import {
  CommissionBasis,
  CommissionPeriod,
  DiscountTarget,
  ValueKind,
} from "../../generated/prisma/enums.js";
import { moneySchema, positiveMoneySchema } from "../../lib/money.js";
import { daySchema, optionalDay, optionalId, optionalText } from "../../lib/schemas.js";

const percent = moneySchema.refine((value) => Number(value) <= 100);

export const salesSettingsSchema = z.object({
  vatEnabled: z.boolean(),
  pricesIncludeVat: z.boolean(),
  discountEnabled: z.boolean(),
  maxDiscount: percent,
  commissionEnabled: z.boolean(),
  blockOverdue: z.boolean(),
});

export const taxRateSchema = z.object({
  code: z.string().trim().min(1).max(30),
  name: z.string().trim().min(2).max(100),
  hsCode: optionalText(30),
  rate: percent,
  effectiveFrom: daySchema,
});

const optionalMoney = z
  .union([z.literal(""), positiveMoneySchema])
  .nullish()
  .transform((value) => value || null);

const period = { startsOn: daySchema, endsOn: optionalDay };
const inOrder = (rule: { startsOn: string; endsOn: string | null }) =>
  !rule.endsOn || rule.endsOn >= rule.startsOn;
const atMostAll = (rule: { kind: ValueKind; value: string }) =>
  rule.kind === "AMOUNT" || Number(rule.value) <= 100;

export const discountRuleSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    target: z.enum(DiscountTarget),
    kind: z.enum(ValueKind),
    value: positiveMoneySchema,
    itemId: optionalId,
    categoryId: optionalId,
    dealerId: optionalId,
    minAmount: moneySchema.default("0"),
    maxAmount: optionalMoney,
    ...period,
    priority: z.number().int().min(1).max(999).default(100),
    stackable: z.boolean().default(false),
    isActive: z.boolean().default(true),
  })
  .refine(inOrder, { path: ["endsOn"] })
  .refine(atMostAll, { path: ["value"] })
  // An item or a category says nothing about a whole order.
  .refine((rule) => rule.target === "LINE" || (!rule.itemId && !rule.categoryId), {
    path: ["target"],
  });

export const commissionRuleSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    dealerId: optionalId,
    period: z.enum(CommissionPeriod),
    basis: z.enum(CommissionBasis),
    kind: z.enum(ValueKind),
    value: positiveMoneySchema,
    minAmount: moneySchema.default("0"),
    ...period,
    isActive: z.boolean().default(true),
  })
  .refine(inOrder, { path: ["endsOn"] })
  .refine(atMostAll, { path: ["value"] });

export type SalesSettingsInput = z.infer<typeof salesSettingsSchema>;
export type TaxRateInput = z.infer<typeof taxRateSchema>;
export type DiscountRuleInput = z.infer<typeof discountRuleSchema>;
export type CommissionRuleInput = z.infer<typeof commissionRuleSchema>;

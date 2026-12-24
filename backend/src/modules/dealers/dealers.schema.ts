import { z } from "zod";
import { isPlace } from "../../config/districts.js";
import { CreditMode } from "../../generated/prisma/enums.js";
import { today } from "../../lib/dates.js";
import { moneySchema, signedMoneySchema } from "../../lib/money.js";
import { pageQuery } from "../../lib/pagination.js";
import { daySchema, optionalDigits, optionalEmail, optionalText } from "../../lib/schemas.js";

const optionalId = z.uuid().nullish().transform((value) => value ?? null);

const dealerFields = z.object({
  /** Empty for the next number. */
  code: optionalText(30),
  name: z.string().trim().min(2).max(150),
  contactPerson: optionalText(100),
  mobile: optionalDigits(40),
  email: optionalEmail,
  billingAddress: optionalText(500),
  deliveryAddress: optionalText(500),
  division: optionalText(30),
  district: optionalText(30),
  area: optionalText(100),
  territoryId: optionalId,
  bin: optionalDigits(30),
  tin: optionalDigits(30),
  salesExecutiveId: optionalId,
  priceListId: optionalId,
  creditMode: z.enum(CreditMode),
  creditLimit: moneySchema,
  creditDays: z.number().int().min(0).max(3650),
  isActive: z.boolean().default(true),
});

const placeRule = {
  check: (input: { division: string | null; district: string | null }) =>
    isPlace(input.division, input.district),
  error: { path: ["district"], message: "Not a district of this division" },
};

export const dealerSchema = dealerFields.refine(placeRule.check, placeRule.error);

export const newDealerSchema = dealerFields
  .extend({
    /** Positive: the dealer owes us. Negative: we hold their advance. */
    openingBalance: signedMoneySchema.default("0"),
    openingDate: daySchema.default(today),
  })
  .refine(placeRule.check, placeRule.error);

export const listDealersSchema = z.object({
  ...pageQuery,
  search: z.string().trim().max(100).optional(),
  status: z.enum(["active", "inactive"]).optional(),
  division: z.string().max(30).optional(),
  district: z.string().max(30).optional(),
  territoryId: z.uuid().optional(),
  salesExecutiveId: z.uuid().optional(),
  sort: z.enum(["name", "code", "createdAt"]).default("name"),
  order: z.enum(["asc", "desc"]).default("asc"),
  language: z.enum(["en", "bn"]).default("en"),
});

export type DealerInput = z.infer<typeof dealerSchema>;
export type NewDealerInput = z.infer<typeof newDealerSchema>;
export type ListDealersQuery = z.infer<typeof listDealersSchema>;

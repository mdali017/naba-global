import { z } from "zod";
import { today } from "../../lib/dates.js";
import { signedMoneySchema } from "../../lib/money.js";
import { pageQuery } from "../../lib/pagination.js";
import { daySchema, optionalDigits, optionalEmail, optionalText } from "../../lib/schemas.js";

export const supplierSchema = z.object({
  /** Empty for the next number. */
  code: optionalText(30),
  name: z.string().trim().min(2).max(150),
  contactPerson: optionalText(100),
  mobile: optionalDigits(40),
  email: optionalEmail,
  address: optionalText(500),
  bin: optionalDigits(30),
  /** Days until a bill has to be paid. */
  paymentDays: z.number().int().min(0).max(3650),
  bankDetails: optionalText(500),
  isActive: z.boolean().default(true),
});

export const newSupplierSchema = supplierSchema.extend({
  /** Positive: we owe the supplier. Negative: they hold our advance. */
  openingBalance: signedMoneySchema.default("0"),
  openingDate: daySchema.default(today),
});

export const listSuppliersSchema = z.object({
  ...pageQuery,
  search: z.string().trim().max(100).optional(),
  status: z.enum(["active", "inactive"]).optional(),
  sort: z.enum(["name", "code", "createdAt"]).default("name"),
  order: z.enum(["asc", "desc"]).default("asc"),
  language: z.enum(["en", "bn"]).default("en"),
});

export type SupplierInput = z.infer<typeof supplierSchema>;
export type NewSupplierInput = z.infer<typeof newSupplierSchema>;
export type ListSuppliersQuery = z.infer<typeof listSuppliersSchema>;

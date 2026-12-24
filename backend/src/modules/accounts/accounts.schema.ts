import { z } from "zod";
import { DocumentStatus, VoucherType } from "../../generated/prisma/enums.js";
import { moneySchema, positiveMoneySchema } from "../../lib/money.js";
import { pageQuery } from "../../lib/pagination.js";
import { daySchema, newId, optionalId, optionalText, pastDaySchema } from "../../lib/schemas.js";

const head = {
  date: pastDaySchema,
  title: z.string().trim().min(2).max(150),
  reference: optionalText(100),
  note: optionalText(1000),
};

const simpleTypes = Object.values(VoucherType).filter((type) => type !== "JOURNAL") as Exclude<
  VoucherType,
  "JOURNAL"
>[];

const simpleVoucher = z.object({
  type: z.enum(simpleTypes),
  ...head,
  amount: positiveMoneySchema,
  /** The cash box or bank. */
  accountId: z.uuid(),
  /** What it is for, or where a transfer goes. Empty for the usual account of this kind. */
  otherAccountId: optionalId,
});

const journalVoucher = z.object({
  type: z.literal("JOURNAL"),
  ...head,
  lines: z
    .array(
      z
        .object({
          accountId: z.uuid(),
          debit: moneySchema.default("0"),
          credit: moneySchema.default("0"),
        })
        // One side or the other, never both.
        .refine((line) => Number(line.debit) > 0 !== Number(line.credit) > 0),
    )
    .min(2)
    .max(50),
});

export const voucherSchema = z.discriminatedUnion("type", [simpleVoucher, journalVoucher]);
export const newVoucherSchema = z.intersection(voucherSchema, z.object({ id: newId }));

const range = { from: daySchema.optional(), to: daySchema.optional() };
const order = z.enum(["asc", "desc"]).default("desc");

export const listVouchersSchema = z.object({
  ...pageQuery,
  ...range,
  search: z.string().trim().max(100).optional(),
  status: z.enum(DocumentStatus).optional(),
  type: z.enum(VoucherType).optional(),
  accountId: z.uuid().optional(),
  sort: z.enum(["date", "number", "amount"]).default("date"),
  order,
});

export const listJournalsSchema = z.object({
  ...pageQuery,
  ...range,
  search: z.string().trim().max(100).optional(),
  accountId: z.uuid().optional(),
  order,
});

export const accountSchema = z.object({
  name: z.string().trim().min(2).max(100),
  group: z.enum(["expense", "income", "loan", "asset", "capital"]),
  isActive: z.boolean().default(true),
});

export const bookSchema = z
  .object({ accountId: z.uuid(), from: daySchema, to: daySchema })
  .refine((query) => query.from <= query.to, { path: ["to"] });

export const matchSchema = z.object({ matched: z.boolean() });

export const closeSchema = z.object({
  /** The last closed day. Empty opens everything again. */
  through: z
    .union([z.literal(""), daySchema])
    .nullable()
    .transform((value) => value || null),
  reason: z.string().trim().min(3).max(300),
});

export type VoucherInput = z.infer<typeof voucherSchema>;
export type NewVoucherInput = z.infer<typeof newVoucherSchema>;
export type ListVouchersQuery = z.infer<typeof listVouchersSchema>;
export type ListJournalsQuery = z.infer<typeof listJournalsSchema>;
export type AccountInput = z.infer<typeof accountSchema>;
export type BookQuery = z.infer<typeof bookSchema>;
export type CloseInput = z.infer<typeof closeSchema>;

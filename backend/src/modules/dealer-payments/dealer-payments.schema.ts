import { z } from "zod";
import { CollectionStatus, PaymentMethod } from "../../generated/prisma/enums.js";
import { positiveMoneySchema } from "../../lib/money.js";
import { pageQuery } from "../../lib/pagination.js";
import {
  daySchema,
  newId,
  optionalDay,
  optionalId,
  optionalText,
  pastDaySchema,
} from "../../lib/schemas.js";

export const paymentSchema = z
  .object({
    dealerId: z.uuid(),
    date: pastDaySchema,
    amount: positiveMoneySchema,
    method: z.enum(PaymentMethod),
    /** The cash box, bank account or mobile wallet it goes into. */
    accountId: z.uuid(),
    /** Cheque or transaction number. */
    reference: optionalText(100),
    chequeDate: optionalDay,
    bankName: optionalText(100),
    collectorId: optionalId,
    note: optionalText(1000),
  })
  .refine((payment) => payment.method !== "CHEQUE" || payment.reference, { path: ["reference"] });

export const newPaymentSchema = z.intersection(paymentSchema, z.object({ id: newId }));

const allocations = z
  .array(
    z.object({
      target: z.enum(["OPENING", "INVOICE", "COMMISSION"]),
      targetId: z.uuid(),
      amount: positiveMoneySchema,
    }),
  )
  .max(200)
  .refine((rows) => new Set(rows.map((row) => row.target + row.targetId)).size === rows.length)
  // Left out: the oldest first. An empty list: all of it is an advance.
  .optional();

export const postSchema = z.object({ allocations });

/** The bank paid the cheque. */
export const clearSchema = z.object({ date: pastDaySchema, allocations });

export const listPaymentsSchema = z.object({
  ...pageQuery,
  search: z.string().trim().max(100).optional(),
  status: z.enum(CollectionStatus).optional(),
  method: z.enum(PaymentMethod).optional(),
  dealerId: z.uuid().optional(),
  from: daySchema.optional(),
  to: daySchema.optional(),
  sort: z.enum(["date", "number", "amount"]).default("date"),
  order: z.enum(["asc", "desc"]).default("desc"),
  language: z.enum(["en", "bn"]).default("en"),
});

export type PaymentInput = z.infer<typeof paymentSchema>;
export type NewPaymentInput = z.infer<typeof newPaymentSchema>;
export type PostInput = z.infer<typeof postSchema>;
export type ClearInput = z.infer<typeof clearSchema>;
export type ListPaymentsQuery = z.infer<typeof listPaymentsSchema>;

import { z } from "zod";
import { DocumentStatus, PaymentMethod } from "../../generated/prisma/enums.js";
import { positiveMoneySchema } from "../../lib/money.js";
import { pageQuery } from "../../lib/pagination.js";
import { daySchema, newId, optionalText, pastDaySchema } from "../../lib/schemas.js";

export const paymentSchema = z.object({
  supplierId: z.uuid(),
  date: pastDaySchema,
  amount: positiveMoneySchema,
  method: z.enum(PaymentMethod),
  /** A cash box, bank account or mobile wallet. */
  accountId: z.uuid(),
  reference: optionalText(100),
  note: optionalText(1000),
});

export const newPaymentSchema = paymentSchema.extend({ id: newId });

export const allocateSchema = z.object({
  /** Left out: the oldest first. An empty list: all of it is an advance. */
  allocations: z
    .array(z.object({ billId: z.uuid().nullable(), amount: positiveMoneySchema }))
    .max(200)
    .refine((rows) => new Set(rows.map((row) => row.billId)).size === rows.length)
    .optional(),
});

export const listPaymentsSchema = z.object({
  ...pageQuery,
  search: z.string().trim().max(100).optional(),
  status: z.enum(DocumentStatus).optional(),
  supplierId: z.uuid().optional(),
  method: z.enum(PaymentMethod).optional(),
  from: daySchema.optional(),
  to: daySchema.optional(),
  sort: z.enum(["date", "number"]).default("date"),
  order: z.enum(["asc", "desc"]).default("desc"),
});

export type PaymentInput = z.infer<typeof paymentSchema>;
export type NewPaymentInput = z.infer<typeof newPaymentSchema>;
export type AllocateInput = z.infer<typeof allocateSchema>;
export type ListPaymentsQuery = z.infer<typeof listPaymentsSchema>;

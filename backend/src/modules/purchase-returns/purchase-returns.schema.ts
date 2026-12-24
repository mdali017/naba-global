import { z } from "zod";
import { DocumentStatus } from "../../generated/prisma/enums.js";
import { positiveQuantitySchema } from "../../lib/money.js";
import { pageQuery } from "../../lib/pagination.js";
import { newId, pastDaySchema } from "../../lib/schemas.js";

export const returnSchema = z.object({
  date: pastDaySchema,
  reason: z.string().trim().min(3).max(300),
  /** In the unit of the order. */
  lines: z
    .array(z.object({ receiptLineId: z.uuid(), quantity: positiveQuantitySchema }))
    .min(1)
    .max(200)
    .refine((lines) => new Set(lines.map((line) => line.receiptLineId)).size === lines.length),
});

export const newReturnSchema = returnSchema.extend({ id: newId, receiptId: z.uuid() });

export const listReturnsSchema = z.object({
  ...pageQuery,
  search: z.string().trim().max(100).optional(),
  status: z.enum(DocumentStatus).optional(),
  sort: z.enum(["date", "number"]).default("date"),
  order: z.enum(["asc", "desc"]).default("desc"),
});

export type ReturnInput = z.infer<typeof returnSchema>;
export type NewReturnInput = z.infer<typeof newReturnSchema>;
export type ListReturnsQuery = z.infer<typeof listReturnsSchema>;

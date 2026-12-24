import { z } from "zod";
import { DocumentStatus } from "../../generated/prisma/enums.js";
import { quantitySchema } from "../../lib/money.js";
import { pageQuery } from "../../lib/pagination.js";
import { daySchema, newId, pastDaySchema } from "../../lib/schemas.js";

export const returnSchema = z.object({
  invoiceId: z.uuid(),
  date: pastDaySchema,
  reason: z.string().trim().min(3).max(300),
  lines: z
    .array(
      z
        .object({
          invoiceLineId: z.uuid(),
          good: quantitySchema.default("0"),
          damaged: quantitySchema.default("0"),
        })
        .refine((line) => Number(line.good) + Number(line.damaged) > 0),
    )
    .min(1)
    .max(200)
    .refine((lines) => new Set(lines.map((line) => line.invoiceLineId)).size === lines.length),
});

export const newReturnSchema = returnSchema.extend({ id: newId });

export const listReturnsSchema = z.object({
  ...pageQuery,
  search: z.string().trim().max(100).optional(),
  status: z.enum(DocumentStatus).optional(),
  dealerId: z.uuid().optional(),
  from: daySchema.optional(),
  to: daySchema.optional(),
  sort: z.enum(["date", "number"]).default("date"),
  order: z.enum(["asc", "desc"]).default("desc"),
});

export type ReturnInput = z.infer<typeof returnSchema>;
export type NewReturnInput = z.infer<typeof newReturnSchema>;
export type ListReturnsQuery = z.infer<typeof listReturnsSchema>;

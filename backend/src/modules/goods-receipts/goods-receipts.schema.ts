import { z } from "zod";
import { DocumentStatus } from "../../generated/prisma/enums.js";
import { quantitySchema } from "../../lib/money.js";
import { pageQuery } from "../../lib/pagination.js";
import { daySchema, newId, optionalText, pastDaySchema } from "../../lib/schemas.js";

export const receiptSchema = z.object({
  date: pastDaySchema,
  challanNumber: optionalText(60),
  note: optionalText(1000),
  /** In the unit of the order. Lines where nothing came can be left out. */
  lines: z
    .array(
      z.object({
        orderLineId: z.uuid(),
        accepted: quantitySchema,
        damaged: quantitySchema.default("0"),
        rejected: quantitySchema.default("0"),
      }),
    )
    .min(1)
    .max(200)
    .refine((lines) => new Set(lines.map((line) => line.orderLineId)).size === lines.length)
    .refine((lines) =>
      lines.some(({ accepted, damaged, rejected }) =>
        [accepted, damaged, rejected].some((quantity) => Number(quantity) > 0),
      ),
    ),
});

export const newReceiptSchema = receiptSchema.extend({ id: newId, orderId: z.uuid() });

export const listReceiptsSchema = z.object({
  ...pageQuery,
  search: z.string().trim().max(100).optional(),
  status: z.enum(DocumentStatus).optional(),
  supplierId: z.uuid().optional(),
  /** Posted receipts that no bill covers yet. */
  unbilled: z.enum(["true"]).optional(),
  from: daySchema.optional(),
  to: daySchema.optional(),
  sort: z.enum(["date", "number"]).default("date"),
  order: z.enum(["asc", "desc"]).default("desc"),
});

export type ReceiptInput = z.infer<typeof receiptSchema>;
export type NewReceiptInput = z.infer<typeof newReceiptSchema>;
export type ListReceiptsQuery = z.infer<typeof listReceiptsSchema>;

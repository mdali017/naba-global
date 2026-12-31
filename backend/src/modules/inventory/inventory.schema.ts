import { z } from "zod";
import { AdjustmentType, DocumentStatus, ItemType } from "../../generated/prisma/enums.js";
import { costSchema, quantitySchema } from "../../lib/money.js";
import { pageQuery } from "../../lib/pagination.js";
import { daySchema, newId, pastDaySchema } from "../../lib/schemas.js";

export const listStockSchema = z.object({
  ...pageQuery,
  search: z.string().trim().max(100).optional(),
  type: z.enum(ItemType).optional(),
  categoryId: z.uuid().optional(),
  /** Available stock below the minimum. */
  low: z.enum(["true"]).optional(),
  sort: z.enum(["name", "sku", "available"]).default("name"),
  order: z.enum(["asc", "desc"]).default("asc"),
  language: z.enum(["en", "bn"]).default("en"),
});

export const stockCardSchema = z.object({
  ...pageQuery,
  from: daySchema.optional(),
  to: daySchema.optional(),
});

const lineSchema = z.object({
  itemId: z.uuid(),
  /** Opening stock, the counted quantity, or what is written off, in the stock unit. */
  quantity: quantitySchema,
  /** Only for opening stock. */
  unitCost: costSchema.optional(),
});

const adjustmentFields = z.object({
  type: z.enum(AdjustmentType),
  date: pastDaySchema,
  reason: z.string().trim().min(3).max(300),
  lines: z
    .array(lineSchema)
    .min(1)
    .max(500)
    .refine((lines) => new Set(lines.map((line) => line.itemId)).size === lines.length),
});

type Fields = z.infer<typeof adjustmentFields>;
/** Counting nothing is a result. Opening stock or a loss of nothing is not. */
const complete = ({ type, lines }: Fields) =>
  lines.every(
    (line) =>
      type === "COUNT" ||
      (Number(line.quantity) > 0 && (type === "WRITE_OFF" || line.unitCost !== undefined)),
  );
const incomplete = { path: ["lines"], message: "Quantity or cost is missing" };

export const adjustmentSchema = adjustmentFields.refine(complete, incomplete);
export const newAdjustmentSchema = adjustmentFields
  .extend({ id: newId })
  .refine(complete, incomplete);

export const listAdjustmentsSchema = z.object({
  ...pageQuery,
  search: z.string().trim().max(100).optional(),
  type: z.enum(AdjustmentType).optional(),
  status: z.enum(DocumentStatus).optional(),
  from: daySchema.optional(),
  to: daySchema.optional(),
  sort: z.enum(["date", "number"]).default("date"),
  order: z.enum(["asc", "desc"]).default("desc"),
});

export const setStockSchema = z.object({
  id: newId,
  itemId: z.uuid(),
  quantity: quantitySchema,
  unitCost: costSchema.optional(),
  reason: z.string().trim().min(1).max(300).default("Stock update"),
});

export type ListStockQuery = z.infer<typeof listStockSchema>;
export type StockCardQuery = z.infer<typeof stockCardSchema>;
export type AdjustmentInput = z.infer<typeof adjustmentSchema>;
export type NewAdjustmentInput = z.infer<typeof newAdjustmentSchema>;
export type ListAdjustmentsQuery = z.infer<typeof listAdjustmentsSchema>;
export type SetStockInput = z.infer<typeof setStockSchema>;

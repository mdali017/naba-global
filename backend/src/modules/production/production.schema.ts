import { z } from "zod";
import { DocumentStatus } from "../../generated/prisma/enums.js";
import { moneySchema, positiveQuantitySchema, quantitySchema } from "../../lib/money.js";
import { pageQuery } from "../../lib/pagination.js";
import { daySchema, newId, optionalText, pastDaySchema } from "../../lib/schemas.js";

const lineSchema = z
  .object({
    itemId: z.uuid(),
    unitId: z.uuid(),
    /** Everything that was used, waste included. */
    quantity: positiveQuantitySchema,
    wasted: quantitySchema.default("0"),
  })
  .refine((line) => Number(line.wasted) <= Number(line.quantity), { path: ["wasted"] });

export const costsSchema = z.object({
  laborCost: moneySchema,
  overheadCost: moneySchema,
  scrapValue: moneySchema,
  abnormalLoss: moneySchema,
});

export const productionSchema = z.object({
  date: pastDaySchema,
  operator: optionalText(100),
  outputItemId: z.uuid(),
  /** In the stock unit of the output. */
  plannedQuantity: quantitySchema.default("0"),
  goodQuantity: positiveQuantitySchema,
  damagedQuantity: quantitySchema.default("0"),
  note: optionalText(1000),
  /** Only from users who may see costs. Left out, they stay as they are. */
  costs: costsSchema.optional(),
  lines: z
    .array(lineSchema)
    .min(1)
    .max(100)
    .refine((lines) => new Set(lines.map((line) => line.itemId)).size === lines.length),
});

export const newProductionSchema = productionSchema.extend({ id: newId });

export const listProductionsSchema = z.object({
  ...pageQuery,
  search: z.string().trim().max(100).optional(),
  status: z.enum(DocumentStatus).optional(),
  from: daySchema.optional(),
  to: daySchema.optional(),
  sort: z.enum(["date", "number"]).default("date"),
  order: z.enum(["asc", "desc"]).default("desc"),
});

export type Costs = z.infer<typeof costsSchema>;
export type ProductionInput = z.infer<typeof productionSchema>;
export type NewProductionInput = z.infer<typeof newProductionSchema>;
export type ListProductionsQuery = z.infer<typeof listProductionsSchema>;

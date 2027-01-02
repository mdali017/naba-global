import { z } from "zod";
import { ItemType } from "../../generated/prisma/enums.js";
import { costSchema, factorSchema, moneySchema, quantitySchema } from "../../lib/money.js";
import { pageQuery } from "../../lib/pagination.js";
import { optionalText } from "../../lib/schemas.js";

const id = z.uuid();
const optionalId = id.nullish().transform((value) => value ?? null);
export const itemTypes = Object.values(ItemType);

export const productSchema = z
  .object({
    sku: z.string().trim().min(1).max(40),
    name: z.string().trim().min(2).max(150),
    type: z.enum(ItemType),
    categoryId: optionalId,
    brandId: optionalId,
    sizeId: optionalId,
    shadeId: optionalId,
    unitId: id,
    /** Only from users who may see costs. Left out, it stays as it is. */
    defaultCost: costSchema.optional(),
    dealerPrice: moneySchema,
    mrp: moneySchema,
    minStock: quantitySchema,
    taxCode: optionalText(40),
    isActive: z.boolean().default(true),
    /** Other units it is bought or sold in: 1 carton is 12 pieces. */
    units: z.array(z.object({ unitId: id, factor: factorSchema })).max(10).default([]),
    /** Prices that differ from the dealer price, per price list. */
    listPrices: z.array(z.object({ listId: id, price: moneySchema })).max(50).default([]),
  })
  .refine(({ unitId, units }) => {
    const ids = [unitId, ...units.map((unit) => unit.unitId)];
    return new Set(ids).size === ids.length;
  }, { path: ["units"], message: "Every unit once" })
  .refine(({ listPrices }) => new Set(listPrices.map((row) => row.listId)).size === listPrices.length, {
    path: ["listPrices"],
    message: "Every price list once",
  });

export const listProductsSchema = z.object({
  ...pageQuery,
  search: z.string().trim().max(100).optional(),
  type: z.enum(ItemType).optional(),
  categoryId: id.optional(),
  brandId: id.optional(),
  status: z.enum(["active", "inactive"]).optional(),
  sort: z.enum(["name", "sku", "createdAt"]).default("createdAt"),
  order: z.enum(["asc", "desc"]).default("desc"),
  language: z.enum(["en", "bn"]).default("en"),
});

export type ProductInput = z.infer<typeof productSchema>;
export type ListProductsQuery = z.infer<typeof listProductsSchema>;

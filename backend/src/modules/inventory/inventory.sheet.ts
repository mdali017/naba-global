import { randomUUID } from "node:crypto";
import { z } from "zod";
import { today, toDate } from "../../lib/dates.js";
import { AppError } from "../../lib/errors.js";
import { costSchema, positiveQuantitySchema } from "../../lib/money.js";
import type { Db } from "../../lib/prisma.js";
import { pastDaySchema } from "../../lib/schemas.js";
import type { ImportDefinition } from "../../services/import.service.js";
import { takeNumber } from "../../services/sequence.service.js";
import type { Language, SheetColumn } from "../../services/spreadsheet.service.js";
import { typeNames } from "../products/item-names.js";
import { postAdjustmentLines } from "./adjustments.service.js";
import type { listStock } from "./stock.service.js";

type Row = Awaited<ReturnType<typeof listStock>>["data"][number];

export const stockColumns = (language: Language, withCost: boolean): SheetColumn<Row>[] => [
  { header: { en: "SKU", bn: "এসকেইউ" }, value: (row) => row.sku },
  { header: { en: "Name", bn: "নাম" }, width: 32, value: (row) => row.name },
  { header: { en: "Type", bn: "ধরন" }, value: (row) => typeNames[row.type][language] },
  { header: { en: "Size", bn: "সাইজ" }, value: (row) => row.size },
  { header: { en: "Unit", bn: "ইউনিট" }, value: (row) => row.unit },
  { header: { en: "In stock", bn: "মজুদ" }, format: "quantity", value: (row) => row.quantity },
  { header: { en: "Reserved", bn: "রিজার্ভ" }, format: "quantity", value: (row) => row.reserved },
  { header: { en: "Available", bn: "বিক্রয়যোগ্য" }, format: "quantity", value: (row) => row.available },
  { header: { en: "Minimum", bn: "সর্বনিম্ন" }, format: "quantity", value: (row) => row.minStock },
  ...(withCost
    ? ([
        { header: { en: "Average cost", bn: "গড় খরচ" }, format: "cost", value: (row) => row.averageCost },
        { header: { en: "Value", bn: "মূল্য" }, format: "money", value: (row) => row.value },
      ] satisfies SheetColumn<Row>[])
    : []),
];

const openingSchema = z.object({
  sku: z.string().trim().min(1).max(40),
  quantity: positiveQuantitySchema,
  unitCost: costSchema,
  date: pastDaySchema.default(today),
});

/** Active items by SKU in small letters, with whether they have their opening stock. */
async function findItems(db: Db, companyId: string, skus: string[]) {
  const rows = await db.$queryRaw<{ id: string; sku: string; opened: boolean }[]>`
    SELECT i.id::text, lower(i.sku) AS sku, EXISTS (
      SELECT 1 FROM erp.stock_movements m
      WHERE m.company_id = i.company_id AND m.item_id = i.id AND m.kind = 'opening'
        AND m.reversal_of_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM erp.stock_movements r WHERE r.reversal_of_id = m.id)
    ) AS opened
    FROM erp.items i
    WHERE i.company_id = ${companyId}::uuid AND i.is_active
      AND lower(i.sku) = ANY(${skus.map((sku) => sku.toLowerCase())})`;
  return new Map(rows.map((row) => [row.sku, row]));
}

/** Opening stock from Excel. An item that has its opening stock is skipped, so it is repeat-safe. */
export const openingStockImport: ImportDefinition<z.infer<typeof openingSchema>> = {
  name: "opening-stock",
  action: "stockAdjustment.import",
  permission: "inventory.approve",
  columns: [
    { key: "sku", header: { en: "SKU", bn: "এসকেইউ" }, required: true, example: "WP-001-5L" },
    { key: "quantity", header: { en: "Quantity", bn: "পরিমাণ" }, required: true, example: "50" },
    { key: "unitCost", header: { en: "Unit cost", bn: "একক খরচ" }, required: true, example: "850.50" },
    { key: "date", header: { en: "Date", bn: "তারিখ" }, example: "2026-12-01" },
  ],
  keyColumn: "sku",
  masters: {},
  toInput: (values) => ({ ...values, date: values.date || undefined }),
  schema: openingSchema,
  findExisting: async (db, companyId, keys) =>
    [...(await findItems(db, companyId, keys))].flatMap(([sku, { opened }]) => (opened ? [sku] : [])),
  findUnknown: async (db, companyId, keys) => {
    const known = await findItems(db, companyId, keys);
    return keys.filter((key) => !known.has(key.toLowerCase()));
  },
  create: async (db, auth, inputs) => {
    if (!auth.permissions.includes("cost.view")) {
      throw new AppError(403, "FORBIDDEN", "Needs permission cost.view");
    }
    const { companyId, userId } = auth;
    const items = await findItems(
      db,
      companyId,
      inputs.map((input) => input.sku),
    );
    // One document per day, so every movement has the date from the file.
    for (const date of [...new Set(inputs.map((input) => input.date))].sort()) {
      const id = randomUUID();
      const number = await takeNumber(db, companyId, "stockAdjustment");
      await db.stockAdjustment.create({
        data: {
          id,
          companyId,
          number,
          type: "OPENING",
          date: toDate(date),
          reason: "Opening stock from Excel",
          createdBy: userId,
        },
      });
      await db.stockAdjustmentLine.createMany({
        data: inputs
          .filter((input) => input.date === date)
          .map(({ sku, quantity, unitCost }) => ({
            companyId,
            adjustmentId: id,
            itemId: items.get(sku.toLowerCase())!.id,
            quantity,
            unitCost,
          })),
      });
      await postAdjustmentLines(db, auth, { id, number, type: "OPENING", date });
      await db.stockAdjustment.update({
        where: { companyId_id: { companyId, id } },
        data: { status: "POSTED" },
      });
    }
  },
};

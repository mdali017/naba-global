import type { ImportDefinition } from "../../services/import.service.js";
import type { SheetColumn } from "../../services/spreadsheet.service.js";
import { findSkus } from "./products.repository.js";
import { itemTypes, type ProductInput, productSchema } from "./products.schema.js";
import { type exportProducts, insertProducts } from "./products.service.js";

type Row = Awaited<ReturnType<typeof exportProducts>>[number];

export const typeNames = {
  RAW_MATERIAL: { en: "Raw material", bn: "কাঁচামাল" },
  PACKAGING: { en: "Packaging", bn: "প্যাকেজিং" },
  FINISHED_GOOD: { en: "Finished good", bn: "তৈরি পণ্য" },
  TRADING_GOOD: { en: "Trading good", bn: "ট্রেডিং পণ্য" },
};

const headers = {
  sku: { en: "SKU", bn: "এসকেইউ" },
  name: { en: "Name", bn: "নাম" },
  type: { en: "Type", bn: "ধরন" },
  category: { en: "Category", bn: "ক্যাটাগরি" },
  brand: { en: "Brand", bn: "ব্র্যান্ড" },
  size: { en: "Size", bn: "সাইজ" },
  shade: { en: "Shade", bn: "শেড" },
  unit: { en: "Unit", bn: "ইউনিট" },
  defaultCost: { en: "Cost", bn: "খরচ" },
  dealerPrice: { en: "Dealer price", bn: "ডিলার দাম" },
  mrp: { en: "MRP", bn: "এমআরপি" },
  minStock: { en: "Minimum stock", bn: "সর্বনিম্ন মজুদ" },
  taxCode: { en: "Tax code", bn: "কর কোড" },
};

export const productColumns = (language: "en" | "bn", withCost: boolean): SheetColumn<Row>[] => [
  { header: headers.sku, value: (row) => row.sku },
  { header: headers.name, width: 32, value: (row) => row.name },
  { header: headers.type, value: (row) => typeNames[row.type][language] },
  { header: headers.category, value: (row) => row.category?.name },
  { header: headers.brand, value: (row) => row.brand?.name },
  { header: headers.size, value: (row) => row.size?.name },
  { header: headers.shade, value: (row) => row.shade?.name },
  { header: headers.unit, value: (row) => row.unit.name },
  ...(withCost
    ? [{ header: headers.defaultCost, format: "cost" as const, value: (row: Row) => row.defaultCost }]
    : []),
  { header: headers.dealerPrice, format: "money", value: (row) => row.dealerPrice },
  { header: headers.mrp, format: "money", value: (row) => row.mrp },
  { header: { en: "In stock", bn: "মজুদ" }, format: "quantity", value: (row) => row.stock.quantity },
  { header: { en: "Available", bn: "বিক্রয়যোগ্য" }, format: "quantity", value: (row) => row.stock.available },
  { header: headers.minStock, format: "quantity", value: (row) => row.minStock },
];

const readType = (text: string) =>
  itemTypes.find((type) =>
    [type, typeNames[type].en, typeNames[type].bn].some(
      (name) => name.toLowerCase() === text.toLowerCase(),
    ),
  );

export const productImport: ImportDefinition<ProductInput> = {
  name: "products",
  action: "product.import",
  permission: "products.create",
  columns: [
    { key: "sku", header: headers.sku, required: true, example: "WP-001-5L" },
    { key: "name", header: headers.name, required: true, example: "Waterproofing coat" },
    { key: "type", header: headers.type, required: true, example: "Finished good" },
    { key: "unit", header: headers.unit, required: true, example: "Bucket" },
    { key: "category", header: headers.category, example: "Waterproofing" },
    { key: "brand", header: headers.brand, example: "NABA" },
    { key: "size", header: headers.size, example: "5L" },
    { key: "shade", header: headers.shade, example: "" },
    { key: "defaultCost", header: headers.defaultCost, example: "850.50" },
    { key: "dealerPrice", header: headers.dealerPrice, example: "1200" },
    { key: "mrp", header: headers.mrp, example: "1400" },
    { key: "minStock", header: headers.minStock, example: "20" },
    { key: "taxCode", header: headers.taxCode, example: "" },
  ],
  keyColumn: "sku",
  masters: { category: "CATEGORY", brand: "BRAND", size: "SIZE", shade: "SHADE", unit: "UNIT" },
  toInput: (values, ids) => ({
    sku: values.sku,
    name: values.name,
    type: readType(values.type ?? ""),
    categoryId: ids.category,
    brandId: ids.brand,
    sizeId: ids.size,
    shadeId: ids.shade,
    unitId: ids.unit,
    defaultCost: values.defaultCost || "0",
    dealerPrice: values.dealerPrice || "0",
    mrp: values.mrp || "0",
    minStock: values.minStock || "0",
    taxCode: values.taxCode,
  }),
  schema: productSchema,
  findExisting: findSkus,
  create: async (db, auth, inputs) => {
    await insertProducts(db, auth, inputs);
  },
};

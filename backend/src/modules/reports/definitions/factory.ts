import { Prisma } from "../../../generated/prisma/client.js";
import { today } from "../../../lib/dates.js";
import type { AuthContext } from "../../auth/auth.repository.js";
import { visibleTypes } from "../../products/products.service.js";
import { loadReadyProductsCost } from "../ready-products-cost.service.js";
import {
  amount,
  between,
  column,
  dateColumn,
  findGrouping,
  type Grouping,
  itemColumns,
  itemJoins,
  itemName,
  linkOf,
  monthColumn,
  monthEnd,
  numberColumn,
  only,
  text,
  typeColumn,
  unitColumn,
} from "../parts.js";
import { defineReports, type ReportRow } from "../report.types.js";
import type { ReportQuery } from "../reports.schema.js";

const { sql, empty } = Prisma;

const movementNames = {
  opening: text("Opening stock", "শুরুর মজুদ"),
  receipt: text("Goods receipt", "মাল গ্রহণ"),
  purchase_return: text("Return to supplier", "সরবরাহকারীকে ফেরত"),
  consumption: text("Used in production", "উৎপাদনে ব্যবহার"),
  output: text("Produced", "উৎপাদন হয়েছে"),
  delivery: text("Delivery", "ডেলিভারি"),
  sales_return: text("Sales return", "বিক্রয় ফেরত"),
  write_off: text("Write-off", "নষ্ট বা হারানো"),
  count: text("Stock count", "স্টক গণনা"),
};
const lossNames = {
  write_off: movementNames.write_off,
  count: text("Difference in a count", "গণনায় তফাত"),
  arrival: text("Damaged on arrival", "নষ্ট অবস্থায় এসেছে"),
  sales_return: text("Came back damaged", "নষ্ট হয়ে ফেরত"),
  production: text("Damaged in production", "উৎপাদনে নষ্ট"),
};

/** Only the kinds of items this user may see, and the ones they asked for. */
const itemFilter = (auth: AuthContext, query: ReportQuery) => sql`
  AND it.type::text = ANY(${visibleTypes(auth)})
  ${query.itemType ? sql`AND it.type::text = ${query.itemType}` : empty}
  ${only(sql`it.id`, query.itemId)}`;

const quantity = (key: string, en: string, bn: string) => column(key, en, bn, "quantity");
const cost = (key: string, en: string, bn: string) => amount(key, en, bn, { needs: "cost.view" });

const productionMonth = sql`date_trunc('month', p.date)::date`;
const productionGroupings: Grouping[] = [
  {
    key: "batch",
    label: text("Production", "উৎপাদন"),
    columns: [
      dateColumn,
      numberColumn,
      { ...itemColumns[0]!, link: false },
      itemColumns[1]!,
      unitColumn,
    ],
    select: sql`p.date AS date, p.number AS number, it.sku AS sku, ${itemName} AS item,
      un.name AS unit`,
    groupBy: sql`p.id, p.date, p.number, it.sku, it.name, sz.name, sh.name, un.name`,
    linkType: "production",
    linkId: sql`p.id`,
    sort: { key: "date", order: "desc" },
  },
  {
    key: "item",
    label: text("Product", "পণ্য"),
    columns: [...itemColumns, unitColumn],
    select: sql`it.sku AS sku, ${itemName} AS item, un.name AS unit`,
    groupBy: sql`it.id, it.sku, it.name, sz.name, sh.name, un.name`,
    linkType: "item",
    linkId: sql`it.id`,
    sort: { key: "good", order: "desc" },
  },
  {
    key: "month",
    label: text("Month", "মাস"),
    columns: [{ ...monthColumn, link: true }],
    select: sql`${productionMonth} AS month`,
    groupBy: productionMonth,
    linkType: "report",
    linkId: sql`'production?from=' || ${productionMonth} || '&to=' || ${monthEnd(productionMonth)}`,
    sort: { key: "month", order: "desc" },
  },
];

export const factoryReports = defineReports([
  {
    key: "ready-products-cost",
    group: "factory",
    title: text("Ready products & cost", "তৈরি পণ্য ও খরচ"),
    note: text(
      "Ready products only. Uses manufacturing cost from product setup and stock-in updates (falls back to previous cost when left blank) to calculate stock cost and profit/loss from active orders.",
      "শুধু তৈরি পণ্য। পণ্য তৈরির ও স্টক-ইনের সময় দেওয়া উৎপাদন খরচ দিয়ে (খালি রাখলে আগের খরচ ধরে) মোট খরচ ও লাভ-ক্ষতি হিসাব করা হয়েছে।",
    ),
    needs: [],
    anyNeeds: ["production.view", "accounts.view"],
    period: "range",
    filters: ["itemId"],
    columns: [
      ...itemColumns,
      unitColumn,
      quantity("stock_in_qty", "Stock in", "স্টক ইন"),
      quantity("stock_qty", "Stock", "মজুদ"),
      column("mfg_unit_cost", "Mfg cost / unit", "প্রতি ইউনিট খরচ", "cost", { needs: "cost.view" }),
      cost("stock_in_cost", "Stock-in cost", "স্টক-ইন খরচ"),
      cost("total_mfg_cost", "Total mfg cost", "মোট উৎপাদন খরচ"),
      column("dealer_price", "Dealer price", "ডিলার দাম", "money"),
      column("sold_qty", "Sold qty", "বিক্রি পরিমাণ", "quantity", { needs: "orders.view" }),
      amount("sales_revenue", "Sales (ex-VAT)", "বিক্রয় (ভ্যাট ছাড়া)", { needs: "orders.view" }),
      cost("sold_mfg_cost", "Sold cost", "বিক্রি হওয়া পণ্যের খরচ"),
      amount("profit_loss", "Profit / Loss", "লাভ / ক্ষতি", { needs: "profit.view" }),
      column("unit_margin", "Margin / unit", "প্রতি ইউনিট লাভ", "money", { needs: "profit.view" }),
    ],
    rows: async (auth, query): Promise<ReportRow[]> => {
      const rows = await loadReadyProductsCost(auth, query);
      return rows.map((row) => ({
        values: {
          sku: row.sku,
          item: row.item,
          unit: row.unit,
          stock_in_qty: row.stockInQty,
          stock_qty: row.stockQty,
          dealer_price: row.dealerPrice,
          ...(row.soldQty !== undefined && { sold_qty: row.soldQty }),
          ...(row.salesRevenue !== undefined && { sales_revenue: row.salesRevenue }),
          ...(row.mfgUnitCost !== undefined && { mfg_unit_cost: row.mfgUnitCost }),
          ...(row.stockInCost !== undefined && { stock_in_cost: row.stockInCost }),
          ...(row.totalMfgCost !== undefined && { total_mfg_cost: row.totalMfgCost }),
          ...(row.soldMfgCost !== undefined && { sold_mfg_cost: row.soldMfgCost }),
          ...(row.profitLoss !== undefined && { profit_loss: row.profitLoss }),
          ...(row.unitMargin !== undefined && { unit_margin: row.unitMargin }),
        },
        link: { type: "item", id: row.id },
      }));
    },
  },
  {
    key: "stock",
    group: "factory",
    title: text("Stock", "মজুদ"),
    note: text(
      "What there was, what came in and went out, and what is left. Reserved goods belong to approved orders.",
      "শুরুতে কত ছিল, কত ঢুকেছে ও বেরিয়েছে, আর কত আছে। রিজার্ভ মাল অনুমোদিত অর্ডারের জন্য রাখা।",
    ),
    needs: ["inventory.view"],
    period: "range",
    filters: ["itemType", "itemId"],
    columns: ({ to }) => [
      ...itemColumns,
      typeColumn,
      unitColumn,
      quantity("opening", "Before", "শুরুতে"),
      quantity("stock_in", "In", "ঢুকেছে"),
      quantity("stock_out", "Out", "বেরিয়েছে"),
      quantity("closing", "After", "শেষে"),
      // Reservations are only known as they are now.
      ...(to >= today()
        ? [
            quantity("reserved", "Reserved", "রিজার্ভ"),
            quantity("available", "Available", "বিক্রির জন্য আছে"),
          ]
        : []),
      cost("value", "Value", "মূল্য"),
    ],
    sort: () => ({ key: "item", order: "asc" }),
    sql: (auth, query) => sql`
      SELECT * FROM (
        SELECT it.sku, ${itemName} AS item, it.type::text AS type, un.name AS unit,
          coalesce(m.opening, 0) AS opening, coalesce(m.stock_in, 0) AS stock_in,
          coalesce(m.stock_out, 0) AS stock_out, coalesce(m.closing, 0) AS closing,
          coalesce(b.reserved, 0) AS reserved,
          coalesce(m.closing, 0) - coalesce(b.reserved, 0) AS available,
          coalesce(m.value, 0) AS value, 'item' AS link_type, it.id AS link_id
        FROM erp.items it ${itemJoins}
        LEFT JOIN (
          SELECT item_id, sum(quantity) AS closing, sum(value) AS value,
            sum(quantity) FILTER (WHERE date < ${query.from}::date) AS opening,
            sum(quantity) FILTER (WHERE date >= ${query.from}::date AND quantity > 0) AS stock_in,
            -sum(quantity) FILTER (WHERE date >= ${query.from}::date AND quantity < 0) AS stock_out
          FROM erp.stock_movements
          WHERE company_id = ${auth.companyId}::uuid AND date <= ${query.to}::date
          GROUP BY item_id
        ) m ON m.item_id = it.id
        LEFT JOIN (
          SELECT item_id, sum(reserved) AS reserved FROM erp.stock_balances
          WHERE company_id = ${auth.companyId}::uuid GROUP BY item_id
        ) b ON b.item_id = it.id
        WHERE it.company_id = ${auth.companyId}::uuid ${itemFilter(auth, query)}
      ) stock WHERE opening <> 0 OR stock_in <> 0 OR stock_out <> 0 OR value <> 0`,
  },
  {
    key: "stock-movements",
    group: "factory",
    title: text("Stock in and out", "মজুদের আসা-যাওয়া"),
    note: text(
      "Every change of stock. Quantities below zero went out.",
      "মজুদের প্রতিটি পরিবর্তন। শূন্যের নিচের পরিমাণ বেরিয়ে গেছে।",
    ),
    needs: ["inventory.view"],
    period: "range",
    filters: ["itemType", "itemId"],
    columns: [
      dateColumn,
      column("kind", "What", "বিবরণ", "text", { labels: movementNames }),
      numberColumn,
      { ...itemColumns[0]!, link: false },
      itemColumns[1]!,
      unitColumn,
      quantity("quantity", "Quantity", "পরিমাণ"),
      cost("value", "Value", "মূল্য"),
    ],
    sort: () => ({ key: "date", order: "desc" }),
    sql: (auth, query) => sql`
      SELECT m.date, m.kind, m.source_number AS number, it.sku, ${itemName} AS item,
        un.name AS unit, m.quantity, m.value, m.source_type AS link_type, m.source_id AS link_id
      FROM erp.stock_movements m
      JOIN erp.items it ON it.company_id = m.company_id AND it.id = m.item_id ${itemJoins}
      WHERE m.company_id = ${auth.companyId}::uuid AND ${between(sql`m.date`, query)}
        ${itemFilter(auth, query)}`,
  },
  {
    key: "stock-losses",
    group: "factory",
    title: text("Damaged and lost stock", "নষ্ট ও হারানো মাল"),
    note: text(
      "Goods damaged on arrival are not paid for, so they cost nothing. A count that found more is below zero.",
      "নষ্ট অবস্থায় আসা মালের দাম দেওয়া হয় না, তাই তাতে ক্ষতি নেই। গণনায় বেশি পেলে তা শূন্যের নিচে।",
    ),
    needs: ["inventory.view"],
    period: "range",
    filters: ["itemType", "itemId"],
    columns: [
      dateColumn,
      column("kind", "What", "বিবরণ", "text", { labels: lossNames, width: 24 }),
      numberColumn,
      { ...itemColumns[0]!, link: false },
      itemColumns[1]!,
      unitColumn,
      quantity("quantity", "Quantity", "পরিমাণ"),
      cost("value", "Loss", "ক্ষতি"),
    ],
    sort: () => ({ key: "date", order: "desc" }),
    sql: (auth, query) => sql`
      SELECT x.date, x.kind, x.number, it.sku, ${itemName} AS item, un.name AS unit, x.quantity,
        x.value, x.link_type, x.link_id
      FROM (
        SELECT date, kind, source_number AS number, item_id, -quantity AS quantity, -value AS value,
          source_type AS link_type, source_id AS link_id
        FROM erp.stock_movements
        WHERE company_id = ${auth.companyId}::uuid AND kind IN ('write_off', 'count')
        UNION ALL
        SELECT g.date, 'arrival', g.number, l.item_id, round(l.damaged * ol.factor, 4), 0,
          'goodsReceipt', g.id
        FROM erp.goods_receipt_lines l
        JOIN erp.goods_receipts g ON g.company_id = l.company_id AND g.id = l.receipt_id
        JOIN erp.purchase_order_lines ol ON ol.company_id = l.company_id AND ol.id = l.order_line_id
        WHERE l.company_id = ${auth.companyId}::uuid AND g.status = 'POSTED' AND l.damaged > 0
        UNION ALL
        SELECT r.date, 'sales_return', r.number, l.item_id, sum(round(l.damaged * il.factor, 4)),
          sum(l.cost_amount) - coalesce((
            SELECT sum(m.value) FROM erp.stock_movements m
            WHERE m.company_id = r.company_id AND m.source_type = 'creditNote'
              AND m.source_id = r.id AND m.item_id = l.item_id AND m.reversal_of_id IS NULL), 0),
          'creditNote', r.id
        FROM erp.sales_return_lines l
        JOIN erp.sales_returns r ON r.company_id = l.company_id AND r.id = l.return_id
        JOIN erp.invoice_lines il ON il.company_id = l.company_id AND il.id = l.invoice_line_id
        WHERE l.company_id = ${auth.companyId}::uuid AND r.status = 'POSTED'
        GROUP BY r.company_id, r.id, r.date, r.number, l.item_id
        HAVING sum(l.damaged) > 0
        UNION ALL
        SELECT date, 'production', number, output_item_id, damaged_quantity, abnormal_loss,
          'production', id
        FROM erp.productions
        WHERE company_id = ${auth.companyId}::uuid AND status = 'POSTED'
          AND (damaged_quantity > 0 OR abnormal_loss > 0)
      ) x
      JOIN erp.items it ON it.company_id = ${auth.companyId}::uuid AND it.id = x.item_id ${itemJoins}
      WHERE ${between(sql`x.date`, query)} ${itemFilter(auth, query)}`,
  },
  {
    key: "production",
    group: "factory",
    title: text("Production", "উৎপাদন"),
    note: text(
      "Only approved production. Cost of good output = materials + labour and overhead − scrap value − abnormal loss.",
      "শুধু অনুমোদিত উৎপাদন। ভালো পণ্যের খরচ = কাঁচামাল + মজুরি ও অন্য খরচ − স্ক্র্যাপ মূল্য − অস্বাভাবিক ক্ষতি।",
    ),
    needs: [],
    anyNeeds: ["production.view", "accounts.view"],
    period: "range",
    by: productionGroupings.map(({ key, label }) => ({ key, label })),
    filters: ["itemId"],
    columns: (query) => {
      const { key, columns } = findGrouping(productionGroupings, query);
      return [
        ...columns,
        // Different products have different stock units, so planned qty is shown per batch/product.
        ...(key === "month" ? [] : [quantity("planned", "Planned", "পরিকল্পিত")]),
        quantity("good", "Good output", "ভালো পণ্য"),
        quantity("damaged", "Damaged", "নষ্ট"),
        cost("materials", "Materials", "কাঁচামাল ও প্যাকেজিং"),
        cost("applied", "Labour and overhead", "মজুরি ও অন্য খরচ"),
        cost("scrap_value", "Scrap value", "স্ক্র্যাপ মূল্য"),
        cost("abnormal_loss", "Abnormal loss", "অস্বাভাবিক ক্ষতি"),
        cost("total_cost", "Total cost", "মোট খরচ"),
        // Different products have no unit cost together.
        ...(key === "month"
          ? []
          : [column("unit_cost", "Unit cost", "একক খরচ", "cost", { needs: "cost.view" as const })]),
      ];
    },
    sort: (query) => findGrouping(productionGroupings, query).sort,
    sql: (auth, query) => {
      const grouping = findGrouping(productionGroupings, query);
      return sql`
        SELECT ${grouping.select}, sum(p.planned_quantity) AS planned,
          sum(p.good_quantity) AS good, sum(p.damaged_quantity) AS damaged,
          sum(coalesce(u.value, 0)) AS materials, sum(p.labor_cost + p.overhead_cost) AS applied,
          sum(p.scrap_value) AS scrap_value, sum(p.abnormal_loss) AS abnormal_loss,
          sum(p.total_cost) AS total_cost,
          round(sum(p.total_cost) / nullif(sum(p.good_quantity), 0), 6) AS unit_cost,
          ${linkOf(grouping)}
        FROM erp.productions p
        JOIN erp.items it ON it.company_id = p.company_id AND it.id = p.output_item_id ${itemJoins}
        LEFT JOIN (
          SELECT production_id, sum(value) AS value FROM erp.production_lines
          WHERE company_id = ${auth.companyId}::uuid GROUP BY production_id
        ) u ON u.production_id = p.id
        WHERE p.company_id = ${auth.companyId}::uuid AND p.status = 'POSTED'
          AND ${between(sql`p.date`, query)} ${only(sql`it.id`, query.itemId)}
        GROUP BY ${grouping.groupBy}`;
    },
  },
  {
    key: "consumption",
    group: "factory",
    title: text("Materials used", "কাঁচামালের ব্যবহার"),
    note: text(
      "Raw materials and packaging that approved production used, waste included.",
      "অনুমোদিত উৎপাদনে ব্যবহার হওয়া কাঁচামাল ও প্যাকেজিং, অপচয়সহ।",
    ),
    needs: ["production.view"],
    period: "range",
    filters: ["itemType", "itemId"],
    columns: [
      ...itemColumns,
      typeColumn,
      unitColumn,
      quantity("used", "Used", "ব্যবহার"),
      quantity("wasted", "Of this wasted", "এর মধ্যে অপচয়"),
      cost("value", "Cost", "খরচ"),
    ],
    sort: () => ({ key: "item", order: "asc" }),
    sql: (auth, query) => sql`
      SELECT it.sku, ${itemName} AS item, it.type::text AS type, un.name AS unit,
        sum(round(l.quantity * l.factor, 4)) AS used, sum(round(l.wasted * l.factor, 4)) AS wasted,
        sum(l.value) AS value, 'item' AS link_type, it.id AS link_id
      FROM erp.production_lines l
      JOIN erp.productions p ON p.company_id = l.company_id AND p.id = l.production_id
      JOIN erp.items it ON it.company_id = l.company_id AND it.id = l.item_id ${itemJoins}
      WHERE l.company_id = ${auth.companyId}::uuid AND p.status = 'POSTED'
        AND ${between(sql`p.date`, query)} ${itemFilter(auth, query)}
      GROUP BY it.id, it.sku, it.name, it.type, sz.name, sh.name, un.name`,
  },
]);

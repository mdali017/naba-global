import { Prisma } from "../../../generated/prisma/client.js";
import { today } from "../../../lib/dates.js";
import { ageing } from "../../../services/ageing.js";
import {
  ageColumns,
  amount,
  between,
  column,
  dateColumn,
  dueColumn,
  findGrouping,
  type Grouping,
  itemColumns,
  itemJoins,
  itemName,
  linkOf,
  methodColumn,
  monthColumn,
  numberColumn,
  only,
  supplierColumn,
  text,
  unitColumn,
} from "../parts.js";
import { defineReports } from "../report.types.js";
import type { ReportQuery } from "../reports.schema.js";

const { sql, empty } = Prisma;

const codeColumn = column("code", "Supplier code", "সরবরাহকারী কোড", "text", {
  link: true,
  nowrap: true,
});
const month = sql`date_trunc('month', m.date)::date`;

const groupings: Grouping[] = [
  {
    key: "receipt",
    label: text("Goods receipt", "মালামাল গ্রহণ"),
    columns: [
      dateColumn,
      numberColumn,
      supplierColumn,
      { ...itemColumns[0]!, link: false },
      itemColumns[1]!,
      unitColumn,
      column("quantity", "Quantity", "পরিমাণ", "quantity"),
    ],
    select: sql`m.date AS date, m.source_number AS number, s.name AS supplier, it.sku AS sku,
      ${itemName} AS item, un.name AS unit, sum(m.quantity) AS quantity`,
    groupBy: sql`m.id, m.date, m.source_number, m.source_type, m.source_id, s.name, it.sku, it.name,
      sz.name, sh.name, un.name`,
    linkId: sql`m.source_id`,
    sort: { key: "date", order: "desc" },
  },
  {
    key: "supplier",
    label: text("Supplier", "সরবরাহকারী"),
    columns: [codeColumn, supplierColumn],
    select: sql`s.code AS code, s.name AS supplier`,
    groupBy: sql`s.id, s.code, s.name`,
    linkType: "supplier",
    linkId: sql`s.id`,
    sort: { key: "net", order: "desc" },
  },
  {
    key: "item",
    label: text("Product", "পণ্য"),
    columns: [...itemColumns, unitColumn, column("quantity", "Quantity", "পরিমাণ", "quantity")],
    select: sql`it.sku AS sku, ${itemName} AS item, un.name AS unit, sum(m.quantity) AS quantity`,
    groupBy: sql`it.id, it.sku, it.name, sz.name, sh.name, un.name`,
    linkType: "item",
    linkId: sql`it.id`,
    sort: { key: "net", order: "desc" },
  },
  {
    key: "month",
    label: text("Month", "মাস"),
    columns: [monthColumn],
    select: sql`${month} AS month`,
    groupBy: month,
    sort: { key: "month", order: "desc" },
  },
];

const orderStatuses = {
  APPROVED: text("Approved", "অনুমোদিত"),
  PARTLY_RECEIVED: text("Partly received", "আংশিক এসেছে"),
  RECEIVED: text("Received", "সব এসেছে"),
  CLOSED: text("Closed", "বন্ধ"),
};

export const purchaseReports = defineReports([
  {
    key: "purchases",
    group: "purchase",
    title: text("Purchases", "ক্রয়"),
    note: text(
      "Goods that came in, at what they cost without VAT, less what went back to the supplier.",
      "যে মাল এসেছে তার ভ্যাট ছাড়া খরচ, সরবরাহকারীকে ফেরত দেওয়া মাল বাদে।",
    ),
    needs: ["supplierBills.view", "cost.view"],
    period: "range",
    by: groupings.map(({ key, label }) => ({ key, label })),
    filters: ["supplierId", "itemId", "itemType"],
    columns: (query) => [
      ...findGrouping(groupings, query).columns,
      amount("received", "Received", "এসেছে"),
      amount("returned", "Sent back", "ফেরত গেছে"),
      amount("net", "Net", "নিট"),
    ],
    sort: (query) => findGrouping(groupings, query).sort,
    sql: (auth, query) => {
      const grouping = findGrouping(groupings, query);
      const link =
        grouping.key === "receipt"
          ? sql`m.source_type AS link_type, m.source_id AS link_id`
          : linkOf(grouping);
      return sql`
        SELECT ${grouping.select},
          coalesce(sum(m.value) FILTER (WHERE m.kind = 'receipt'), 0) AS received,
          coalesce(-sum(m.value) FILTER (WHERE m.kind = 'purchase_return'), 0) AS returned,
          sum(m.value) AS net, ${link}
        FROM erp.stock_movements m
        JOIN erp.items it ON it.company_id = m.company_id AND it.id = m.item_id ${itemJoins}
        LEFT JOIN erp.purchase_returns pr ON pr.company_id = m.company_id
          AND m.source_type = 'purchaseReturn' AND pr.id = m.source_id
        JOIN erp.goods_receipts g ON g.company_id = m.company_id
          AND g.id = coalesce(pr.receipt_id, m.source_id)
        JOIN erp.purchase_orders o ON o.company_id = g.company_id AND o.id = g.order_id
        JOIN erp.suppliers s ON s.company_id = o.company_id AND s.id = o.supplier_id
        WHERE m.company_id = ${auth.companyId}::uuid AND m.kind IN ('receipt', 'purchase_return')
          AND ${between(sql`m.date`, query)}
          ${only(sql`s.id`, query.supplierId)} ${only(sql`it.id`, query.itemId)}
          ${query.itemType ? sql`AND it.type::text = ${query.itemType}` : empty}
        GROUP BY ${grouping.groupBy}`;
    },
  },
  {
    key: "purchase-orders",
    group: "purchase",
    title: text("Purchase orders", "ক্রয় আদেশ"),
    note: text(
      "Approved orders without VAT: what came of them, and how much of it has a bill.",
      "অনুমোদিত আদেশ, ভ্যাট ছাড়া: কত এসেছে, আর তার কতটার বিল হয়েছে।",
    ),
    needs: ["purchaseOrders.view", "supplierBills.view", "cost.view"],
    period: "range",
    filters: ["supplierId"],
    columns: [
      dateColumn,
      numberColumn,
      supplierColumn,
      column("status", "Status", "অবস্থা", "text", { labels: orderStatuses }),
      amount("ordered", "Ordered", "আদেশ"),
      amount("received", "Received", "এসেছে"),
      amount("billed", "With a bill", "বিল হয়েছে"),
      amount("unbilled", "Without a bill", "বিল হয়নি"),
    ],
    sort: () => ({ key: "date", order: "desc" }),
    sql: (auth, query) => sql`
      SELECT date, number, supplier, status, ordered, received, billed, received - billed AS unbilled,
        'purchaseOrder' AS link_type, id AS link_id
      FROM (
        SELECT o.id, o.date, o.number, s.name AS supplier, o.status::text AS status,
          o.landed_cost + (SELECT coalesce(sum(round(l.quantity * l.unit_cost, 2) - l.discount), 0)
            FROM erp.purchase_order_lines l
            WHERE l.company_id = o.company_id AND l.order_id = o.id) AS ordered,
          coalesce(r.received, 0) AS received, coalesce(r.billed, 0) AS billed
        FROM erp.purchase_orders o
        JOIN erp.suppliers s ON s.company_id = o.company_id AND s.id = o.supplier_id
        LEFT JOIN (
          SELECT g.order_id, sum(gl.value) AS received,
            sum(gl.value) FILTER (WHERE b.status = 'POSTED') AS billed
          FROM erp.goods_receipts g
          JOIN erp.goods_receipt_lines gl ON gl.company_id = g.company_id AND gl.receipt_id = g.id
          LEFT JOIN erp.supplier_bills b ON b.company_id = g.company_id AND b.id = g.bill_id
          WHERE g.company_id = ${auth.companyId}::uuid AND g.status = 'POSTED'
          GROUP BY g.order_id
        ) r ON r.order_id = o.id
        WHERE o.company_id = ${auth.companyId}::uuid AND ${between(sql`o.date`, query)}
          AND o.status IN ('APPROVED', 'PARTLY_RECEIVED', 'RECEIVED', 'CLOSED')
          ${only(sql`s.id`, query.supplierId)}
      ) orders`,
  },
  {
    key: "supplier-bills",
    group: "purchase",
    title: text("Supplier bills", "সরবরাহকারীর বিল"),
    needs: ["supplierBills.view"],
    period: "range",
    filters: ["supplierId", "due"],
    columns: [
      dateColumn,
      numberColumn,
      supplierColumn,
      column("invoice", "Supplier's invoice", "সরবরাহকারীর ইনভয়েস"),
      amount("net", "Net", "নিট"),
      amount("tax", "VAT", "ভ্যাট"),
      amount("total", "Total", "মোট"),
      column("due_date", "Due date", "পরিশোধের তারিখ", "date"),
      amount("open", "Not paid yet", "বাকি"),
      dueColumn,
    ],
    sort: () => ({ key: "date", order: "desc" }),
    sql: (auth, query) => sql`
      SELECT * FROM (
        SELECT b.date, b.number, s.name AS supplier, b.invoice_number AS invoice,
          b.net_amount AS net, b.tax_amount AS tax, o.total, b.due_date,
          greatest(o.open, 0) AS open,
          CASE WHEN o.open <= 0 THEN 'PAID' WHEN b.due_date < ${today()}::date THEN 'OVERDUE'
            ELSE 'OPEN' END AS due,
          'supplierBill' AS link_type, b.id AS link_id
        FROM erp.supplier_bills b
        JOIN erp.supplier_debts o ON o.company_id = b.company_id AND o.bill_id = b.id
        JOIN erp.suppliers s ON s.company_id = b.company_id AND s.id = b.supplier_id
        WHERE b.company_id = ${auth.companyId}::uuid AND b.status = 'POSTED'
          AND ${between(sql`b.date`, query)} ${only(sql`s.id`, query.supplierId)}
      ) bills
      ${query.due ? sql`WHERE due = ${query.due} OR (due = 'OVERDUE' AND ${query.due} = 'OPEN')` : empty}`,
  },
  {
    key: "payables",
    group: "purchase",
    title: text("Owed to suppliers by age", "বয়স অনুযায়ী সরবরাহকারীর পাওনা"),
    note: text(
      "As it is today. Goods without a bill are not in it, and advances are not taken off.",
      "আজকের অবস্থা। বিল ছাড়া মাল এতে নেই, আর অগ্রিম বাদ দেওয়া হয়নি।",
    ),
    needs: ["supplierBills.view"],
    period: "now",
    filters: ["supplierId"],
    columns: [
      codeColumn,
      supplierColumn,
      amount("due", "Owed", "পাওনা"),
      ...ageColumns,
      amount("advance", "Advance", "অগ্রিম"),
    ],
    sort: () => ({ key: "due", order: "desc" }),
    // The advance is what the books say less than the open bills, so both always agree.
    sql: (auth, query) => sql`
      SELECT * FROM (
        SELECT s.code, s.name AS supplier, coalesce(o.due, 0) AS due,
          coalesce(o.current, 0) AS current, coalesce(o.days30, 0) AS days30,
          coalesce(o.days60, 0) AS days60, coalesce(o.days90, 0) AS days90,
          coalesce(o.older, 0) AS older, coalesce(o.due, 0) - coalesce(b.balance, 0) AS advance,
          'supplier' AS link_type, s.id AS link_id
        FROM erp.suppliers s
        LEFT JOIN (${ageing(auth.companyId, "supplier")}) o ON o.party_id = s.id
        LEFT JOIN (
          SELECT l.supplier_id, sum(l.credit - l.debit) AS balance
          FROM erp.journal_lines l
          JOIN erp.accounts a ON a.company_id = l.company_id AND a.id = l.account_id
          WHERE l.company_id = ${auth.companyId}::uuid
            AND a.system_key IN ('payables', 'supplierAdvances')
          GROUP BY l.supplier_id
        ) b ON b.supplier_id = s.id
        WHERE s.company_id = ${auth.companyId}::uuid ${only(sql`s.id`, query.supplierId)}
      ) owed WHERE due <> 0 OR advance <> 0`,
  },
  {
    key: "supplier-payments",
    group: "purchase",
    title: text("Payments to suppliers", "সরবরাহকারীকে পেমেন্ট"),
    note: text("Undone payments are below zero.", "রিভার্স করা পেমেন্ট শূন্যের নিচে।"),
    needs: ["supplierPayments.view"],
    period: "range",
    filters: ["supplierId", "method"],
    columns: [
      dateColumn,
      numberColumn,
      supplierColumn,
      methodColumn,
      column("account", "Paid from", "কোথা থেকে", "text", { width: 24 }),
      column("reference", "Reference", "রেফারেন্স"),
      amount("paid", "Paid", "পরিশোধ"),
    ],
    sort: () => ({ key: "date", order: "desc" }),
    sql: (auth, query: ReportQuery) => sql`
      SELECT e.date, p.number, s.name AS supplier, p.method::text AS method, a.name AS account,
        p.reference, l.credit - l.debit AS paid,
        'supplierPayment' AS link_type, p.id AS link_id
      FROM erp.journal_entries e
      JOIN erp.journal_lines l ON l.company_id = e.company_id AND l.entry_id = e.id
      JOIN erp.accounts a ON a.company_id = l.company_id AND a.id = l.account_id
        AND a.money_kind IS NOT NULL
      JOIN erp.supplier_payments p ON p.company_id = e.company_id AND p.id = e.source_id
      JOIN erp.suppliers s ON s.company_id = p.company_id AND s.id = p.supplier_id
      WHERE e.company_id = ${auth.companyId}::uuid AND e.source_type = 'supplierPayment'
        AND ${between(sql`e.date`, query)} ${only(sql`s.id`, query.supplierId)}
        ${query.method ? sql`AND p.method::text = ${query.method}` : empty}`,
  },
]);

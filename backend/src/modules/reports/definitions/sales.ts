import { Prisma } from "../../../generated/prisma/client.js";
import { today } from "../../../lib/dates.js";
import type { AuthContext } from "../../auth/auth.repository.js";
import { ownDealers } from "../../dealers/dealers.repository.js";
import {
  groupOrdersByItem,
  groupOrdersByKey,
  loadEnrichedOrders,
  selectOrdersForReport,
} from "../order-sales.service.js";
import {
  amount,
  between,
  column,
  dateColumn,
  dealerColumn,
  dueColumn,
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
  reportLink,
  text,
  unitColumn,
} from "../parts.js";
import { defineReports, type ReportRow } from "../report.types.js";
import type { ReportQuery } from "../reports.schema.js";

const { sql, empty } = Prisma;

/**
 * Discount without VAT, as it is in the books. With prices that include VAT, the discount on the
 * invoice includes it as well.
 */
const discountOf = sql`
  CASE WHEN i.prices_include_vat THEN greatest(l.gross_amount
      - round(l.gross_amount * l.tax_rate / (100 + l.tax_rate), 2) - l.net_amount, 0)
    ELSE l.discount_amount END`;

const returnLines = (date: Prisma.Sql, sign: 1 | -1) => sql`
  SELECT ${date} AS date, r.invoice_id, r.dealer_id, i.sales_executive_id, l.item_id,
    0::numeric AS sold, ${sign} * round((l.good + l.damaged) * il.factor, 4) AS returned,
    0::numeric AS sales, 0::numeric AS discount, ${sign} * l.net_amount AS returns,
    ${sign} * -l.tax_amount AS tax, 0::numeric AS transport, ${sign} * -l.cost_amount AS cost
  FROM erp.sales_return_lines l
  JOIN erp.sales_returns r ON r.company_id = l.company_id AND r.id = l.return_id
  JOIN erp.invoices i ON i.company_id = r.company_id AND i.id = r.invoice_id
  JOIN erp.invoice_lines il ON il.company_id = l.company_id AND il.id = l.invoice_line_id`;

/**
 * Everything that was sold and sent back, line by line and without VAT. A return that was undone
 * later counts back on that day, like in the books, so every period agrees with them.
 */
export function salesFacts(auth: AuthContext, query: ReportQuery) {
  const { companyId } = auth;
  const undoneOn = sql`(
    SELECT min(e.date) FROM erp.journal_entries e
    WHERE e.company_id = r.company_id AND e.source_type = 'creditNote' AND e.source_id = r.id
      AND e.reversal_of_id IS NOT NULL)`;
  return sql`
    SELECT f.*, d.name AS dealer, d.code AS dealer_code, d.territory_id
    FROM (
      SELECT i.date, i.id AS invoice_id, i.dealer_id, i.sales_executive_id, l.item_id,
        round(l.quantity * l.factor, 4) AS sold, 0::numeric AS returned,
        l.net_amount + ${discountOf} AS sales, ${discountOf} AS discount, 0::numeric AS returns,
        l.tax_amount AS tax, 0::numeric AS transport, l.cost_amount AS cost
      FROM erp.invoice_lines l
      JOIN erp.invoices i ON i.company_id = l.company_id AND i.id = l.invoice_id
      WHERE i.company_id = ${companyId}::uuid AND ${between(sql`i.date`, query)}
      UNION ALL
      SELECT i.date, i.id, i.dealer_id, i.sales_executive_id, NULL, 0, 0, 0, 0, 0, 0,
        i.transport_charge, 0
      FROM erp.invoices i
      WHERE i.company_id = ${companyId}::uuid AND ${between(sql`i.date`, query)}
        AND i.transport_charge <> 0
      UNION ALL
      ${returnLines(sql`r.date`, 1)}
      WHERE r.company_id = ${companyId}::uuid AND r.status IN ('POSTED', 'REVERSED')
        AND ${between(sql`r.date`, query)}
      UNION ALL
      SELECT * FROM (
        ${returnLines(sql`coalesce(${undoneOn}, r.date)`, -1)}
        WHERE r.company_id = ${companyId}::uuid AND r.status = 'REVERSED'
      ) undone WHERE ${between(sql`undone.date`, query)}
    ) f
    JOIN erp.dealers d ON d.company_id = ${companyId}::uuid AND d.id = f.dealer_id
    WHERE true ${ownDealers(auth, sql`f.dealer_id`)}
      ${only(sql`f.dealer_id`, query.dealerId)}
      ${only(sql`f.sales_executive_id`, query.salesExecutiveId)}
      ${only(sql`d.territory_id`, query.territoryId)}
      ${only(sql`f.item_id`, query.itemId)}`;
}

/** How sales can be put together. Every row leads to the invoices behind it. */
const groupings = (query: ReportQuery): Grouping[] => {
  const invoices = (extra: Prisma.Sql) => ({
    linkType: "report",
    linkId: reportLink("invoices", query, extra),
  });
  const byDay = (first: Prisma.Sql, last: Prisma.Sql) => ({
    linkType: "report",
    linkId: sql`'invoices?from=' || ${first} || '&to=' || ${last}`,
  });
  const month = sql`date_trunc('month', f.date)::date`;
  const newest = (key: string) => ({ key, order: "desc" as const });
  const best = newest("net");
  return [
    {
      key: "day",
      label: text("Day", "দিন"),
      columns: [{ ...dateColumn, link: true }],
      select: sql`f.date AS date`,
      groupBy: sql`f.date`,
      ...byDay(sql`f.date`, sql`f.date`),
      sort: newest("date"),
    },
    {
      key: "month",
      label: text("Month", "মাস"),
      columns: [{ ...monthColumn, link: true }],
      select: sql`${month} AS month`,
      groupBy: month,
      ...byDay(month, monthEnd(month)),
      sort: newest("month"),
    },
    {
      key: "dealer",
      label: text("Dealer", "ডিলার"),
      columns: [
        column("code", "Dealer code", "ডিলার কোড", "text", { link: true, nowrap: true }),
        dealerColumn,
      ],
      select: sql`f.dealer_code AS code, f.dealer AS dealer`,
      groupBy: sql`f.dealer_id, f.dealer_code, f.dealer`,
      ...invoices(sql`'&dealerId=' || f.dealer_id`),
      sort: best,
    },
    {
      key: "territory",
      label: text("Territory", "এলাকা"),
      columns: [column("territory", "Territory", "এলাকা", "text", { link: true, width: 28 })],
      select: sql`tr.name AS territory`,
      joins: sql`LEFT JOIN erp.master_values tr ON tr.id = f.territory_id`,
      groupBy: sql`f.territory_id, tr.name`,
      ...invoices(sql`'&territoryId=' || f.territory_id`),
      sort: best,
    },
    {
      key: "executive",
      label: text("Sales executive", "সেলস এক্সিকিউটিভ"),
      columns: [
        column("executive", "Sales executive", "সেলস এক্সিকিউটিভ", "text", { link: true, width: 28 }),
      ],
      select: sql`ex.name AS executive`,
      joins: sql`LEFT JOIN erp.users ex ON ex.id = f.sales_executive_id`,
      groupBy: sql`f.sales_executive_id, ex.name`,
      ...invoices(sql`'&salesExecutiveId=' || f.sales_executive_id`),
      sort: best,
    },
    {
      key: "item",
      label: text("Product", "পণ্য"),
      columns: [
        ...itemColumns,
        unitColumn,
        column("sold", "Sold", "বিক্রি", "quantity"),
        column("returned", "Returned", "ফেরত", "quantity"),
        column("net_qty", "Net qty", "নিট পরিমাণ", "quantity"),
      ],
      select: sql`it.sku AS sku, ${itemName} AS item, un.name AS unit, sum(f.sold) AS sold,
        sum(f.returned) AS returned, sum(f.sold - f.returned) AS net_qty`,
      // Leaves out transport, which belongs to no product.
      joins: sql`JOIN erp.items it ON it.id = f.item_id ${itemJoins}`,
      groupBy: sql`it.id, it.sku, it.name, sz.name, sh.name, un.name`,
      linkType: "item",
      linkId: sql`it.id`,
      sort: best,
    },
  ];
};

const salesFigures = [
  amount("sales", "Sales", "বিক্রয়"),
  amount("discount", "Discount", "ছাড়"),
  amount("returns", "Returns", "ফেরত"),
  amount("net", "Net sales", "নিট বিক্রয়"),
];
const profitFigures = [
  amount("cost", "Cost of goods", "পণ্যের খরচ", { needs: "cost.view" }),
  amount("profit", "Gross profit", "মোট লাভ", { needs: "profit.view" }),
];

const executiveColumn = column("executive", "Sales executive", "সেলস এক্সিকিউটিভ", "text", {
  width: 24,
});

const orderStatusLabels = {
  PROCESSING: text("Processing", "চলমান"),
  COMPLETE: text("Complete", "সম্পন্ন"),
  CANCELLED: text("Cancelled", "বাতিল"),
};
const yesNoLabels = {
  YES: text("Yes", "হ্যাঁ"),
  NO: text("No", "না"),
};

const orderSalesGroupings = [
  { key: "order", label: text("Order", "অর্ডার") },
  { key: "day", label: text("Day", "দিন") },
  { key: "month", label: text("Month", "মাস") },
  { key: "dealer", label: text("Dealer", "ডিলার") },
  { key: "item", label: text("Product", "পণ্য") },
];

const orderMoneyColumns = [
  amount("processing", "Processing", "চলমান"),
  amount("complete", "Complete", "সম্পন্ন"),
  amount("net", "Net (ex-VAT)", "নিট (ভ্যাট ছাড়া)"),
  amount("tax", "VAT", "ভ্যাট"),
  amount("transport", "Transport", "পরিবহন"),
  amount("total", "Total", "মোট"),
  amount("paid", "Paid", "জমা"),
  amount("due", "Due", "বাকি"),
];

export const salesReports = defineReports([
  {
    key: "order-sales",
    group: "sales",
    title: text("Order sales", "অর্ডার ভিত্তিক বিক্রয়"),
    note: text(
      "From sales orders (Processing and Complete). Cancelled orders are excluded unless filtered.",
      "সেলস অর্ডার থেকে (চলমান ও সম্পন্ন)। আলাদাভাবে না বাছলে বাতিল অর্ডার বাদ দেওয়া হয়।",
    ),
    needs: ["orders.view"],
    period: "range",
    by: orderSalesGroupings,
    filters: ["dealerId", "salesExecutiveId", "territoryId", "itemId", "orderStatus"],
    columns: (query) => {
      switch (query.by) {
        case "day":
          return [
            { ...dateColumn, link: true },
            column("orders", "Orders", "অর্ডার", "count"),
            ...orderMoneyColumns,
          ];
        case "month":
          return [
            { ...monthColumn, link: true },
            column("orders", "Orders", "অর্ডার", "count"),
            ...orderMoneyColumns,
          ];
        case "dealer":
          return [
            column("code", "Dealer code", "ডিলার কোড", "text", { link: true, nowrap: true }),
            dealerColumn,
            column("orders", "Orders", "অর্ডার", "count"),
            ...orderMoneyColumns,
          ];
        case "item":
          return [
            ...itemColumns,
            unitColumn,
            column("orders", "Orders", "অর্ডার", "count"),
            column("quantity", "Ordered qty", "অর্ডার পরিমাণ", "quantity"),
            amount("discount", "Discount", "ছাড়"),
            amount("net", "Net (ex-VAT)", "নিট (ভ্যাট ছাড়া)"),
            amount("tax", "VAT", "ভ্যাট"),
            amount("total", "Total", "মোট"),
          ];
        default:
          return [
            dateColumn,
            numberColumn,
            dealerColumn,
            column("status", "Status", "অবস্থা", "text", { labels: orderStatusLabels }),
            column("invoiced", "Invoiced", "ইনভয়েস", "text", { labels: yesNoLabels }),
            amount("net", "Net (ex-VAT)", "নিট (ভ্যাট ছাড়া)"),
            amount("tax", "VAT", "ভ্যাট"),
            amount("transport", "Transport", "পরিবহন"),
            amount("total", "Total", "মোট"),
            amount("paid", "Paid", "জমা"),
            amount("due", "Due", "বাকি"),
          ];
      }
    },
    rows: async (auth, query): Promise<ReportRow[]> => {
      const all = await loadEnrichedOrders(auth, query);
      const selected = selectOrdersForReport(all, query.orderStatus);
      const byRange = (first: string, last: string) => ({
        type: "report",
        id: `order-sales?from=${first}&to=${last}${query.orderStatus ? `&orderStatus=${query.orderStatus}` : ""}`,
      });
      switch (query.by) {
        case "day":
          return groupOrdersByKey(
            selected,
            (order) => ({ id: order.date, values: { date: order.date } }),
            (day) => byRange(day, day),
          ).sort((a, b) => (b.values.date ?? "").localeCompare(a.values.date ?? ""));
        case "month": {
          const monthEndStr = (month: string) => {
            const [y, m] = month.split("-").map(Number) as [number, number];
            return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
          };
          return groupOrdersByKey(
            selected,
            (order) => {
              const month = `${order.date.slice(0, 7)}-01`;
              return { id: month, values: { month } };
            },
            (month) => byRange(month, monthEndStr(month)),
          ).sort((a, b) => (b.values.month ?? "").localeCompare(a.values.month ?? ""));
        }
        case "dealer":
          return groupOrdersByKey(
            selected,
            (order) => ({
              id: order.dealerId,
              values: { code: order.dealerCode, dealer: order.dealerName },
            }),
            (dealerId) => ({
              type: "report",
              id: `order-sales?from=${query.from}&to=${query.to}&dealerId=${dealerId}${query.orderStatus ? `&orderStatus=${query.orderStatus}` : ""}`,
            }),
          ).sort((a, b) => Number(b.values.total) - Number(a.values.total));
        case "item":
          return groupOrdersByItem(selected, query.itemId);
        default:
          return selected.map((order) => ({
            values: {
              date: order.date,
              number: order.number,
              dealer: order.dealerName,
              status: order.displayStatus,
              invoiced: order.invoiced ? "YES" : "NO",
              net: order.net.toFixed(2),
              tax: order.tax.toFixed(2),
              transport: order.transport.toFixed(2),
              total: order.total.toFixed(2),
              paid: order.paid.toFixed(2),
              due: order.due.toFixed(2),
            },
            link: { type: "order", id: order.id },
          }));
      }
    },
  },
  {
    key: "sales",
    group: "sales",
    title: text("Sales", "বিক্রয়"),
    note: text(
      "Without VAT. Goods that came back are taken off on the day of the credit note.",
      "ভ্যাট ছাড়া। ফেরত আসা মাল ক্রেডিট নোটের তারিখে বাদ যায়।",
    ),
    needs: ["invoices.view"],
    period: "range",
    by: groupings({} as ReportQuery).map(({ key, label }) => ({ key, label })),
    filters: ["dealerId", "salesExecutiveId", "territoryId", "itemId"],
    columns: (query) => {
      const { key, columns } = findGrouping(groupings(query), query);
      // An invoice with two products would count twice.
      const isItem = key === "item";
      return [
        ...columns,
        ...(isItem ? [] : [column("invoices", "Invoices", "ইনভয়েস", "count", { total: true })]),
        ...salesFigures,
        amount("tax", "VAT", "ভ্যাট"),
        ...(isItem ? [] : [amount("transport", "Transport", "পরিবহন")]),
        ...profitFigures,
      ];
    },
    sort: (query) => findGrouping(groupings(query), query).sort,
    sql: (auth, query) => {
      const grouping = findGrouping(groupings(query), query);
      return sql`
        SELECT ${grouping.select},
          count(DISTINCT f.invoice_id) FILTER (WHERE f.sold > 0) AS invoices,
          sum(f.sales) AS sales, sum(f.discount) AS discount, sum(f.returns) AS returns,
          sum(f.sales - f.discount - f.returns) AS net, sum(f.tax) AS tax,
          sum(f.transport) AS transport, sum(f.cost) AS cost,
          sum(f.sales - f.discount - f.returns - f.cost) AS profit,
          ${linkOf(grouping)}
        FROM (${salesFacts(auth, query)}) f
        ${grouping.joins ?? empty}
        GROUP BY ${grouping.groupBy}`;
    },
  },
  {
    key: "invoices",
    group: "sales",
    title: text("Invoices", "ইনভয়েস"),
    note: text(
      "Every invoice of the period and what is still to be paid of it today.",
      "এই সময়ের সব ইনভয়েস, আর তার কত টাকা আজও বাকি।",
    ),
    needs: ["invoices.view"],
    period: "range",
    filters: ["dealerId", "salesExecutiveId", "territoryId", "due"],
    columns: [
      dateColumn,
      numberColumn,
      dealerColumn,
      executiveColumn,
      amount("net", "Net", "নিট"),
      amount("tax", "VAT", "ভ্যাট"),
      amount("transport", "Transport", "পরিবহন"),
      amount("total", "Total", "মোট"),
      column("due_date", "Due date", "পরিশোধের তারিখ", "date"),
      amount("open", "Not paid yet", "বাকি"),
      dueColumn,
      ...profitFigures,
    ],
    sort: () => ({ key: "date", order: "desc" }),
    sql: (auth, query) => sql`
      SELECT * FROM (
        SELECT i.date, i.number, i.dealer_name AS dealer, ex.name AS executive,
          i.net_amount AS net, i.tax_amount AS tax, i.transport_charge AS transport, i.total,
          i.due_date, o.open, i.cost_amount AS cost, i.net_amount - i.cost_amount AS profit,
          CASE WHEN o.open <= 0 THEN 'PAID' WHEN i.due_date < ${today()}::date THEN 'OVERDUE'
            ELSE 'OPEN' END AS due,
          'invoice' AS link_type, i.id AS link_id
        FROM erp.invoices i
        JOIN erp.dealer_debts o ON o.company_id = i.company_id AND o.target = 'INVOICE'
          AND o.target_id = i.id
        JOIN erp.dealers d ON d.company_id = i.company_id AND d.id = i.dealer_id
        LEFT JOIN erp.users ex ON ex.id = i.sales_executive_id
        WHERE i.company_id = ${auth.companyId}::uuid AND ${between(sql`i.date`, query)}
          ${ownDealers(auth, sql`i.dealer_id`)}
          ${only(sql`i.dealer_id`, query.dealerId)}
          ${only(sql`i.sales_executive_id`, query.salesExecutiveId)}
          ${only(sql`d.territory_id`, query.territoryId)}
      ) invoices
      ${query.due ? sql`WHERE due = ${query.due} OR (due = 'OVERDUE' AND ${query.due} = 'OPEN')` : empty}`,
  },
  {
    key: "sales-returns",
    group: "sales",
    title: text("Sales returns", "বিক্রয় ফেরত"),
    note: text("Only approved credit notes.", "শুধু অনুমোদিত ক্রেডিট নোট।"),
    needs: ["returns.view"],
    period: "range",
    filters: ["dealerId", "salesExecutiveId", "territoryId"],
    columns: [
      dateColumn,
      numberColumn,
      column("invoice", "Invoice", "ইনভয়েস"),
      dealerColumn,
      column("reason", "Reason", "কারণ", "text", { width: 32 }),
      amount("net", "Net", "নিট"),
      amount("tax", "VAT", "ভ্যাট"),
      amount("total", "Total", "মোট"),
    ],
    sort: () => ({ key: "date", order: "desc" }),
    sql: (auth, query) => sql`
      SELECT r.date, r.number, i.number AS invoice, d.name AS dealer, r.reason,
        r.net_amount AS net, r.tax_amount AS tax, r.total,
        'creditNote' AS link_type, r.id AS link_id
      FROM erp.sales_returns r
      JOIN erp.invoices i ON i.company_id = r.company_id AND i.id = r.invoice_id
      JOIN erp.dealers d ON d.company_id = r.company_id AND d.id = r.dealer_id
      WHERE r.company_id = ${auth.companyId}::uuid AND r.status = 'POSTED'
        AND ${between(sql`r.date`, query)}
        ${ownDealers(auth, sql`r.dealer_id`)}
        ${only(sql`r.dealer_id`, query.dealerId)}
        ${only(sql`i.sales_executive_id`, query.salesExecutiveId)}
        ${only(sql`d.territory_id`, query.territoryId)}`,
  },
]);

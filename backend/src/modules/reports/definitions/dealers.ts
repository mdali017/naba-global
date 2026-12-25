import { Prisma } from "../../../generated/prisma/client.js";
import { ageing } from "../../../services/ageing.js";
import { ownDealers } from "../../dealers/dealers.repository.js";
import {
  ageColumns,
  amount,
  between,
  column,
  dateColumn,
  dealerColumn,
  findGrouping,
  type Grouping,
  linkOf,
  methodColumn,
  monthColumn,
  monthEnd,
  numberColumn,
  only,
  text,
} from "../parts.js";
import { defineReports } from "../report.types.js";
import type { ReportQuery } from "../reports.schema.js";

const { sql, empty } = Prisma;

const received = amount("received", "Received", "আদায়");
const collectorColumn = column("collector", "Collected by", "কে আদায় করেছেন", "text", { width: 24 });
const codeColumn = column("code", "Dealer code", "ডিলার কোড", "text", {
  link: true,
  nowrap: true,
});

const collectionGroupings = ({ from, to }: ReportQuery): Grouping[] => {
  const month = sql`date_trunc('month', c.date)::date`;
  const days = (first: Prisma.Sql, last: Prisma.Sql) => ({
    linkType: "report",
    linkId: sql`'collections?from=' || ${first} || '&to=' || ${last}`,
  });
  const range = `collections?from=${from}&to=${to}`;
  const most = { key: "received", order: "desc" as const };
  return [
    {
      key: "payment",
      label: text("Payment", "পেমেন্ট"),
      columns: [
        dateColumn,
        numberColumn,
        dealerColumn,
        methodColumn,
        column("account", "Received in", "কোথায় জমা", "text", { width: 24 }),
        column("reference", "Reference", "রেফারেন্স"),
        collectorColumn,
      ],
      select: sql`c.date AS date, c.number AS number, c.dealer AS dealer, c.method AS method,
        c.account AS account, c.reference AS reference, c.collector AS collector`,
      groupBy: sql`c.line_id, c.date, c.number, c.dealer, c.method, c.account, c.reference,
        c.collector, c.payment_id`,
      linkType: "receipt",
      linkId: sql`c.payment_id`,
      sort: { key: "date", order: "desc" },
    },
    {
      key: "day",
      label: text("Day", "দিন"),
      columns: [{ ...dateColumn, link: true }],
      select: sql`c.date AS date`,
      groupBy: sql`c.date`,
      ...days(sql`c.date`, sql`c.date`),
      sort: { key: "date", order: "desc" },
    },
    {
      key: "month",
      label: text("Month", "মাস"),
      columns: [{ ...monthColumn, link: true }],
      select: sql`${month} AS month`,
      groupBy: month,
      ...days(month, monthEnd(month)),
      sort: { key: "month", order: "desc" },
    },
    {
      key: "dealer",
      label: text("Dealer", "ডিলার"),
      columns: [codeColumn, dealerColumn],
      select: sql`c.code AS code, c.dealer AS dealer`,
      groupBy: sql`c.dealer_id, c.code, c.dealer`,
      linkType: "report",
      linkId: sql`${`${range}&dealerId=`} || c.dealer_id`,
      sort: most,
    },
    {
      key: "method",
      label: text("Method", "মাধ্যম"),
      columns: [{ ...methodColumn, link: true }],
      select: sql`c.method AS method`,
      groupBy: sql`c.method`,
      linkType: "report",
      linkId: sql`${`${range}&method=`} || c.method`,
      sort: most,
    },
    {
      key: "collector",
      label: text("Collected by", "কে আদায় করেছেন"),
      columns: [collectorColumn],
      select: sql`c.collector AS collector`,
      groupBy: sql`c.collector_id, c.collector`,
      sort: most,
    },
  ];
};

const waitingLabels = {
  CLAIMED: text("To be checked", "যাচাই বাকি"),
  PENDING_CLEARANCE: text("Cheque not cleared yet", "চেক ক্লিয়ার হয়নি"),
};

/** What dealers owe less what they paid too much: both accounts together, line by line. */
const dealerAccounts = sql`a.system_key IN ('receivables', 'dealerAdvances')`;

export const dealerReports = defineReports([
  {
    key: "dues",
    group: "dealers",
    title: text("Dues by age", "বয়স অনুযায়ী বকেয়া"),
    note: text(
      "As it is today. Advances are not taken off, and cheques that wait do not lower the due.",
      "আজকের অবস্থা। অগ্রিম বাদ দেওয়া হয়নি, আর অপেক্ষমাণ চেকে বকেয়া কমে না।",
    ),
    needs: ["payments.view"],
    period: "now",
    filters: ["dealerId", "salesExecutiveId", "territoryId"],
    columns: [
      codeColumn,
      dealerColumn,
      amount("due", "Due", "বকেয়া"),
      ...ageColumns,
      amount("advance", "Advance", "অগ্রিম"),
      amount("cheques", "Cheques waiting", "অপেক্ষমাণ চেক"),
    ],
    sort: () => ({ key: "due", order: "desc" }),
    sql: (auth, query) => sql`
      SELECT * FROM (
        SELECT d.code, d.name AS dealer, coalesce(o.due, 0) AS due,
          coalesce(o.current, 0) AS current, coalesce(o.days30, 0) AS days30,
          coalesce(o.days60, 0) AS days60, coalesce(o.days90, 0) AS days90,
          coalesce(o.older, 0) AS older,
          coalesce((SELECT sum(k.open) FROM erp.dealer_credits k
            WHERE k.company_id = d.company_id AND k.dealer_id = d.id AND k.open > 0), 0) AS advance,
          coalesce((SELECT sum(p.amount) FROM erp.dealer_payments p
            WHERE p.company_id = d.company_id AND p.dealer_id = d.id
              AND p.status = 'PENDING_CLEARANCE'), 0) AS cheques,
          'dealerDues' AS link_type, d.id AS link_id
        FROM erp.dealers d
        LEFT JOIN (${ageing(auth.companyId, "dealer")}) o ON o.party_id = d.id
        WHERE d.company_id = ${auth.companyId}::uuid ${ownDealers(auth, sql`d.id`)}
          ${only(sql`d.id`, query.dealerId)}
          ${only(sql`d.sales_executive_id`, query.salesExecutiveId)}
          ${only(sql`d.territory_id`, query.territoryId)}
      ) dues WHERE due <> 0 OR advance <> 0 OR cheques <> 0`,
  },
  {
    key: "dealer-balances",
    group: "dealers",
    title: text("Dealer balances", "ডিলারের হিসাব"),
    note: text(
      "A balance below zero is an advance. Open a dealer for the statement.",
      "শূন্যের নিচের ব্যালেন্স মানে অগ্রিম। স্টেটমেন্টের জন্য ডিলার খুলুন।",
    ),
    needs: ["payments.view"],
    period: "range",
    filters: ["dealerId", "salesExecutiveId", "territoryId"],
    columns: [
      codeColumn,
      dealerColumn,
      amount("opening", "Balance before", "আগের ব্যালেন্স"),
      amount("invoiced", "Invoiced", "ইনভয়েস"),
      amount("received", "Received", "আদায়"),
      amount("credited", "Credit notes", "ক্রেডিট নোট"),
      amount("other", "Other changes", "অন্য পরিবর্তন"),
      amount("closing", "Balance after", "শেষের ব্যালেন্স"),
    ],
    sort: () => ({ key: "closing", order: "desc" }),
    sql: (auth, query) => {
      const inPeriod = (source?: string) => sql`FILTER (WHERE ${between(sql`e.date`, query)}
        ${source ? sql`AND e.source_type = ${source}` : empty})`;
      return sql`
        SELECT * FROM (
          SELECT b.code, b.dealer, b.opening, b.invoiced, b.received, b.credited,
            b.closing - b.opening - b.invoiced + b.received + b.credited AS other, b.closing,
            'dealerStatement' AS link_type, b.id AS link_id
          FROM (
            SELECT d.id, d.code, d.name AS dealer,
              coalesce(sum(l.debit - l.credit) FILTER (WHERE e.date < ${query.from}::date), 0) AS opening,
              coalesce(sum(l.debit - l.credit) ${inPeriod("invoice")}, 0) AS invoiced,
              coalesce(sum(l.credit - l.debit) ${inPeriod("receipt")}, 0) AS received,
              coalesce(sum(l.credit - l.debit) ${inPeriod("creditNote")}, 0) AS credited,
              sum(l.debit - l.credit) AS closing
            FROM erp.journal_lines l
            JOIN erp.journal_entries e ON e.company_id = l.company_id AND e.id = l.entry_id
            JOIN erp.accounts a ON a.company_id = l.company_id AND a.id = l.account_id
            JOIN erp.dealers d ON d.company_id = l.company_id AND d.id = l.dealer_id
            WHERE l.company_id = ${auth.companyId}::uuid AND ${dealerAccounts}
              AND e.date <= ${query.to}::date ${ownDealers(auth, sql`d.id`)}
              ${only(sql`d.id`, query.dealerId)}
              ${only(sql`d.sales_executive_id`, query.salesExecutiveId)}
              ${only(sql`d.territory_id`, query.territoryId)}
            GROUP BY d.id, d.code, d.name
          ) b
        ) balances
        WHERE opening <> 0 OR invoiced <> 0 OR received <> 0 OR credited <> 0 OR closing <> 0`;
    },
  },
  {
    key: "collections",
    group: "dealers",
    title: text("Collections", "আদায়"),
    note: text(
      "Money that is in the books. A cheque counts on the day the bank paid it. Undone payments are below zero.",
      "যে টাকা হিসাবে জমা হয়েছে। চেক ধরা হয় ব্যাংক যেদিন টাকা দিয়েছে। রিভার্স করা পেমেন্ট শূন্যের নিচে।",
    ),
    needs: ["payments.view"],
    period: "range",
    by: collectionGroupings({} as ReportQuery).map(({ key, label }) => ({ key, label })),
    filters: ["dealerId", "method", "salesExecutiveId", "territoryId"],
    columns: (query) => [...findGrouping(collectionGroupings(query), query).columns, received],
    sort: (query) => findGrouping(collectionGroupings(query), query).sort,
    sql: (auth, query) => {
      const grouping = findGrouping(collectionGroupings(query), query);
      return sql`
        SELECT ${grouping.select}, sum(c.amount) AS received, ${linkOf(grouping)}
        FROM (
          SELECT l.id AS line_id, e.date, p.id AS payment_id, p.number, p.method::text AS method,
            p.reference, a.name AS account, d.id AS dealer_id, d.code, d.name AS dealer,
            p.collector_id, u.name AS collector, l.debit - l.credit AS amount
          FROM erp.journal_entries e
          JOIN erp.journal_lines l ON l.company_id = e.company_id AND l.entry_id = e.id
          JOIN erp.accounts a ON a.company_id = l.company_id AND a.id = l.account_id
            AND a.money_kind IS NOT NULL
          JOIN erp.dealer_payments p ON p.company_id = e.company_id AND p.id = e.source_id
          JOIN erp.dealers d ON d.company_id = p.company_id AND d.id = p.dealer_id
          LEFT JOIN erp.users u ON u.id = p.collector_id
          WHERE e.company_id = ${auth.companyId}::uuid AND e.source_type = 'receipt'
            AND ${between(sql`e.date`, query)}
            ${ownDealers(auth, sql`d.id`)}
            ${only(sql`d.id`, query.dealerId)}
            ${only(sql`d.sales_executive_id`, query.salesExecutiveId)}
            ${only(sql`d.territory_id`, query.territoryId)}
            ${query.method ? sql`AND p.method::text = ${query.method}` : empty}
        ) c
        GROUP BY ${grouping.groupBy}`;
    },
  },
  {
    key: "waiting-payments",
    group: "dealers",
    title: text("Payments that do not count yet", "যে পেমেন্ট এখনো হিসাবে আসেনি"),
    note: text(
      "Claims that accounts has to check, and cheques the bank has not paid. They lower no due.",
      "হিসাব বিভাগ যা এখনো যাচাই করেনি, আর ব্যাংক যে চেকের টাকা এখনো দেয়নি। এতে বকেয়া কমে না।",
    ),
    needs: ["payments.view"],
    period: "now",
    filters: ["dealerId"],
    columns: [
      dateColumn,
      numberColumn,
      dealerColumn,
      methodColumn,
      column("reference", "Reference", "রেফারেন্স"),
      column("cheque_date", "Cheque date", "চেকের তারিখ", "date"),
      column("status", "Status", "অবস্থা", "text", { labels: waitingLabels, width: 24 }),
      amount("amount", "Amount", "টাকা"),
    ],
    sort: () => ({ key: "date", order: "asc" }),
    sql: (auth, query) => sql`
      SELECT p.date, p.number, d.name AS dealer, p.method::text AS method, p.reference,
        p.cheque_date, p.status::text AS status, p.amount,
        'receipt' AS link_type, p.id AS link_id
      FROM erp.dealer_payments p
      JOIN erp.dealers d ON d.company_id = p.company_id AND d.id = p.dealer_id
      WHERE p.company_id = ${auth.companyId}::uuid AND p.status IN ('CLAIMED', 'PENDING_CLEARANCE')
        ${ownDealers(auth, sql`d.id`)} ${only(sql`d.id`, query.dealerId)}`,
  },
]);


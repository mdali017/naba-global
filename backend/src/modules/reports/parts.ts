import type { AccountKey } from "../../config/accounts.js";
import { Prisma } from "../../generated/prisma/client.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { methodNames } from "../dealer-payments/dealer-payments.sheet.js";
import { typeNames } from "../products/item-names.js";
import type { ColumnKind, ReportColumn, Text } from "./report.types.js";
import type { ReportQuery } from "./reports.schema.js";

const { sql, empty } = Prisma;

export const text = (en: string, bn: string): Text => ({ en, bn });

type Extra = Omit<ReportColumn, "key" | "header" | "kind">;
/** column("net", "Net sales", "নিট বিক্রয়", "money", { total: true }) */
export const column = (
  key: string,
  en: string,
  bn: string,
  kind: ColumnKind = "text",
  extra: Extra = {},
): ReportColumn => ({ key, header: { en, bn }, kind, ...extra });
/** An amount with its sum below the rows. */
export const amount = (key: string, en: string, bn: string, extra: Extra = {}) =>
  column(key, en, bn, "money", { total: true, ...extra });

export const dateColumn = column("date", "Date", "তারিখ", "date");
export const monthColumn = column("month", "Month", "মাস", "month");
export const numberColumn = column("number", "Number", "নম্বর", "text", {
  link: true,
  nowrap: true,
});
export const dealerColumn = column("dealer", "Dealer", "ডিলার", "text", { width: 32 });
export const supplierColumn = column("supplier", "Supplier", "সরবরাহকারী", "text", { width: 32 });
export const itemColumns = [
  column("sku", "SKU", "SKU", "text", { link: true }),
  column("item", "Product", "পণ্য", "text", { width: 34 }),
];
export const unitColumn = column("unit", "Unit", "ইউনিট");
export const typeColumn = column("type", "Type", "ধরন", "text", { labels: typeNames });
export const methodColumn = column("method", "Method", "মাধ্যম", "text", { labels: methodNames });

export const accountNames: Partial<Record<AccountKey, Text>> = {
  receivables: { en: "Dealer dues", bn: "ডিলারের বকেয়া" },
  rawMaterials: { en: "Stock: raw materials", bn: "স্টক: কাঁচামাল" },
  packaging: { en: "Stock: packaging", bn: "স্টক: প্যাকেজিং" },
  finishedGoods: { en: "Stock: finished goods", bn: "স্টক: তৈরি পণ্য" },
  tradingGoods: { en: "Stock: trading goods", bn: "স্টক: কেনাবেচার পণ্য" },
  scrap: { en: "Scrap that can be sold", bn: "বিক্রিযোগ্য স্ক্র্যাপ" },
  supplierAdvances: { en: "Advances to suppliers", bn: "সরবরাহকারীকে অগ্রিম" },
  employeeAdvances: { en: "Advances to employees", bn: "কর্মচারীকে অগ্রিম" },
  fixedAssets: { en: "Fixed assets", bn: "স্থায়ী সম্পদ" },
  inputTax: { en: "VAT paid on purchases", bn: "কেনায় দেওয়া ভ্যাট" },
  payables: { en: "Owed to suppliers", bn: "সরবরাহকারীর পাওনা" },
  receivedNotInvoiced: { en: "Goods received without a bill", bn: "বিল ছাড়া পাওয়া মাল" },
  dealerAdvances: { en: "Advances from dealers", bn: "ডিলারের অগ্রিম" },
  commissionsPayable: { en: "Commissions to settle", bn: "দেওয়ার মতো কমিশন" },
  salariesPayable: { en: "Salaries to pay", bn: "দেওয়ার মতো বেতন" },
  loans: { en: "Loans", bn: "ঋণ" },
  outputTax: { en: "VAT collected on sales", bn: "বিক্রিতে নেওয়া ভ্যাট" },
  capital: { en: "Owner's capital", bn: "মালিকের মূলধন" },
  drawings: { en: "Owner's drawings", bn: "মালিকের উত্তোলন" },
  openingBalances: { en: "Opening balances", bn: "শুরুর ব্যালেন্স" },
  sales: { en: "Sales", bn: "বিক্রি" },
  salesReturns: { en: "Sales returns", bn: "বিক্রয় ফেরত" },
  salesDiscounts: { en: "Discounts given", bn: "দেওয়া ছাড়" },
  transportIncome: { en: "Transport charged to dealers", bn: "ডিলারের কাছ থেকে পরিবহন" },
  otherIncome: { en: "Other income", bn: "অন্য আয়" },
  costOfSales: { en: "Cost of goods sold", bn: "বিক্রি হওয়া পণ্যের খরচ" },
  productionCosts: { en: "Labour and overhead in products", bn: "পণ্যে যোগ হওয়া মজুরি ও খরচ" },
  stockLosses: { en: "Stock losses", bn: "স্টকের ক্ষতি" },
  purchaseDifferences: { en: "Purchase price differences", bn: "কেনার দামের পার্থক্য" },
  salaries: { en: "Salaries", bn: "বেতন" },
  commissions: { en: "Dealer commissions", bn: "ডিলার কমিশন" },
  financeCosts: { en: "Interest and bank charges", bn: "সুদ ও ব্যাংক চার্জ" },
  otherExpenses: { en: "Other expenses", bn: "অন্যান্য খরচ" },
};
/** A built-in account as a code that `accountLabels` turns into words. Others have their own name. */
export const accountName = sql`
  CASE WHEN a.system_key IS NULL OR a.money_kind IS NOT NULL THEN a.name
    ELSE 'account:' || a.system_key END`;
export const accountLabels = Object.fromEntries(
  Object.entries(accountNames).map(([key, name]) => [`account:${key}`, name]),
);

/** The name of an item with its size and shade. Needs `itemJoins`. */
export const itemName = sql`concat_ws(' · ', it.name, sz.name, sh.name)`;
export const itemJoins = sql`
  JOIN erp.master_values un ON un.company_id = it.company_id AND un.id = it.unit_id
  LEFT JOIN erp.master_values sz ON sz.company_id = it.company_id AND sz.id = it.size_id
  LEFT JOIN erp.master_values sh ON sh.company_id = it.company_id AND sh.id = it.shade_id`;

/** AND column = value, or nothing without a value. */
export const only = (name: Prisma.Sql, value: string | undefined) =>
  value ? sql`AND ${name} = ${value}::uuid` : empty;
export const between = (name: Prisma.Sql, { from, to }: Pick<ReportQuery, "from" | "to">) =>
  sql`${name} BETWEEN ${from}::date AND ${to}::date`;

/** The same rule as dealerScope: who sees only their own dealers gets nothing about the others. */
export const ownDealers = ({ companyId, userId, assignedOnly }: AuthContext, name: Prisma.Sql) =>
  assignedOnly
    ? sql`AND ${name} IN (
        SELECT own.id FROM erp.dealers own
        WHERE own.company_id = ${companyId}::uuid AND (own.sales_executive_id = ${userId}::uuid
          OR EXISTS (SELECT 1 FROM erp.membership_territories mt
            WHERE mt.company_id = own.company_id AND mt.territory_id = own.territory_id
              AND mt.user_id = ${userId}::uuid)))`
    : empty;

/** Link to another report with the same days. The rest of its address is in `extra`. */
export const reportLink = (report: string, { from, to }: ReportQuery, extra: Prisma.Sql) =>
  sql`${`${report}?from=${from}&to=${to}`} || ${extra}`;
export const monthEnd = (name: Prisma.Sql) =>
  sql`(${name} + interval '1 month' - interval '1 day')::date`;

/**
 * One way to put rows together: what is shown in front, and what it is grouped by. The figures
 * are the same for every grouping of a report.
 */
export type Grouping = {
  key: string;
  label: Text;
  columns: ReportColumn[];
  select: Prisma.Sql;
  joins?: Prisma.Sql;
  groupBy: Prisma.Sql;
  linkType?: string;
  linkId?: Prisma.Sql;
  sort: { key: string; order: "asc" | "desc" };
};
export const findGrouping = <G extends { key: string }>(groupings: G[], { by }: ReportQuery) =>
  groupings.find((grouping) => grouping.key === by) ?? groupings[0]!;
export const linkOf = ({ linkType, linkId }: Grouping) =>
  sql`${linkType ?? null}::text AS link_type, (${linkId ?? sql`NULL`})::text AS link_id`;

/** What is not paid yet, by how many days it is late. The steps are those of the SRD. */
export const ageColumns = [
  amount("current", "Not due yet", "মেয়াদ আছে"),
  amount("days30", "1–30 days late", "১–৩০ দিন পার"),
  amount("days60", "31–60 days late", "৩১–৬০ দিন পার"),
  amount("days90", "61–90 days late", "৬১–৯০ দিন পার"),
  amount("older", "Over 90 days late", "৯০ দিনের বেশি পার"),
];

export const dueLabels: Record<string, Text> = {
  PAID: text("Paid", "পরিশোধিত"),
  OPEN: text("Not paid yet", "বাকি আছে"),
  OVERDUE: text("Overdue", "মেয়াদ পার"),
};
export const dueColumn = column("due", "Status", "অবস্থা", "text", { labels: dueLabels });

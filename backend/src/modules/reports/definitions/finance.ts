import { Prisma } from "../../../generated/prisma/client.js";
import type { AccountType } from "../../../generated/prisma/enums.js";
import { AppError } from "../../../lib/errors.js";
import { Decimal, moneyText, sum } from "../../../lib/money.js";
import { prisma } from "../../../lib/prisma.js";
import { getBook } from "../../accounts/books.service.js";
import type { AuthContext } from "../../auth/auth.repository.js";
import {
  accountLabels,
  accountName,
  amount,
  between,
  column,
  dateColumn,
  findGrouping,
  type Grouping,
  linkOf,
  monthColumn,
  monthEnd,
  numberColumn,
  text,
} from "../parts.js";
import { defineReports, type ReportRow } from "../report.types.js";
import type { ReportQuery } from "../reports.schema.js";

const { sql } = Prisma;

const accountColumn = column("account", "Account", "খাত", "text", {
  labels: accountLabels,
  link: true,
  width: 34,
});
const codeColumn = column("code", "Code", "কোড");

/** The journals behind an account, for the same days. */
const journals = ({ from, to }: ReportQuery) => `from=${from}&to=${to}&accountId=`;

const month = sql`date_trunc('month', e.date)::date`;
const year = sql`date_trunc('year', e.date)::date`;
const resultGroupings = (query: ReportQuery): Grouping[] => {
  const days = (first: Prisma.Sql, last: Prisma.Sql) => ({
    linkType: "report",
    linkId: sql`'income-expense?by=account&from=' || ${first} || '&to=' || ${last}`,
  });
  return [
    {
      key: "account",
      label: text("Account", "খাত"),
      columns: [codeColumn, accountColumn],
      select: sql`a.code AS code, ${accountName} AS account`,
      groupBy: sql`a.id, a.code, a.name, a.system_key, a.money_kind`,
      linkType: "journals",
      linkId: sql`${journals(query)} || a.id`,
      sort: { key: "code", order: "asc" },
    },
    {
      key: "day",
      label: text("Day", "দিন"),
      columns: [{ ...dateColumn, link: true }],
      select: sql`e.date AS date`,
      groupBy: sql`e.date`,
      ...days(sql`e.date`, sql`e.date`),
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
      key: "year",
      label: text("Year", "বছর"),
      columns: [column("year", "Year", "বছর", "text", { link: true })],
      select: sql`to_char(${year}, 'YYYY') AS year`,
      groupBy: year,
      ...days(year, sql`(${year} + interval '1 year' - interval '1 day')::date`),
      sort: { key: "year", order: "desc" },
    },
  ];
};

type AccountSum = {
  id: string;
  code: string;
  name: string;
  key: string | null;
  type: AccountType;
  /** Credit less debit: income is above zero, an expense below. */
  result: string;
};

const resultsOf = ({ companyId }: AuthContext, query: ReportQuery) => prisma.$queryRaw<AccountSum[]>`
  SELECT a.id::text, a.code, ${accountName} AS name, a.system_key AS key, a.type::text AS type,
    sum(l.credit - l.debit)::text AS result
  FROM erp.journal_lines l
  JOIN erp.journal_entries e ON e.company_id = l.company_id AND e.id = l.entry_id
  JOIN erp.accounts a ON a.company_id = l.company_id AND a.id = l.account_id
  WHERE l.company_id = ${companyId}::uuid AND a.type IN ('INCOME', 'EXPENSE')
    AND ${between(sql`e.date`, query)}
  GROUP BY a.id, a.code, a.name, a.system_key, a.money_kind, a.type
  HAVING sum(l.credit - l.debit) <> 0
  ORDER BY a.code`;

/** Lines of the statement that are sums. The accounts between them keep their own names. */
const statementLabels = {
  ...accountLabels,
  "sum:netSales": text("Net sales", "নিট বিক্রয়"),
  "sum:grossProfit": text("Gross profit", "মোট লাভ"),
  "sum:operatingProfit": text("Operating profit", "পরিচালন লাভ"),
  "sum:netProfit": text("Net profit", "নিট লাভ"),
};

/** Net sales, gross, operating and net profit, in the order of the SRD. */
export async function getProfitAndLoss(auth: AuthContext, query: ReportQuery) {
  const accounts = await resultsOf(auth, query);
  const sales = ["sales", "salesDiscounts", "salesReturns"];
  const [cost, finance] = [["costOfSales"], ["financeCosts"]];
  const named = (keys: string[]) =>
    keys.flatMap((key) => accounts.filter((account) => account.key === key));
  const special = [...sales, ...cost, ...finance];
  const others = accounts.filter(({ key }) => !special.includes(key ?? ""));
  const total = (rows: AccountSum[]) => sum(rows.map((row) => row.result));

  const netSales = total(named(sales));
  const grossProfit = netSales.plus(total(named(cost)));
  const operatingProfit = grossProfit.plus(total(others));
  const netProfit = operatingProfit.plus(total(named(finance)));
  return {
    netSales,
    grossProfit,
    operatingProfit,
    netProfit,
    sections: [
      { accounts: named(sales), label: "sum:netSales", value: netSales },
      { accounts: named(cost), label: "sum:grossProfit", value: grossProfit },
      {
        // Other income first, then what was spent.
        accounts: [
          ...others.filter(({ type }) => type === "INCOME"),
          ...others.filter(({ type }) => type === "EXPENSE"),
        ],
        label: "sum:operatingProfit",
        value: operatingProfit,
      },
      { accounts: named(finance), label: "sum:netProfit", value: netProfit },
    ],
  };
}

const bookLabels = {
  "edge:before": text("Balance before", "আগের ব্যালেন্স"),
  "edge:after": text("Balance after", "শেষের ব্যালেন্স"),
  voucher: text("Entry", "এন্ট্রি"),
  receipt: text("Payment from a dealer", "ডিলারের পেমেন্ট"),
  dealerRefund: text("Refund to a dealer", "ডিলারকে টাকা ফেরত"),
  supplierPayment: text("Payment to a supplier", "সরবরাহকারীকে পেমেন্ট"),
  salaryPayment: text("Salary payment", "বেতন পেমেন্ট"),
  commission: text("Commission", "কমিশন"),
};

/** A cash box or bank from day to day. Without a choice, the first one. */
async function bookRows(auth: AuthContext, query: ReportQuery): Promise<ReportRow[]> {
  const accountId =
    query.accountId ??
    (
      await prisma.account.findFirst({
        where: { companyId: auth.companyId, moneyKind: { not: null } },
        select: { id: true },
        orderBy: { code: "asc" },
      })
    )?.id;
  if (!accountId) return [];
  const book = await getBook(auth, { accountId, from: query.from, to: query.to });
  // More than the book reads at once: its last balance would be wrong.
  if (book.rows.length >= 5000) {
    throw new AppError(422, "REPORT_TOO_LARGE", "Choose fewer days");
  }
  const edge = (date: string, what: string, balance: string): ReportRow => ({
    values: { date, what, number: null, note: null, in: null, out: null, balance },
    strong: true,
  });
  return [
    edge(query.from, "edge:before", book.opening),
    ...book.rows.map(
      (row): ReportRow => ({
        values: {
          date: row.date,
          what: row.sourceType,
          number: row.sourceNumber,
          note: row.note,
          in: new Decimal(row.debit).isZero() ? null : row.debit,
          out: new Decimal(row.credit).isZero() ? null : row.credit,
          balance: row.balance,
        },
        link: { type: row.sourceType, id: row.sourceId },
      }),
    ),
    edge(query.to, "edge:after", book.closing),
  ];
}

export const financeReports = defineReports([
  {
    key: "profit-loss",
    group: "finance",
    title: text("Profit and loss", "লাভ-ক্ষতি"),
    note: text(
      "Without VAT. Money that is collected, loans and the owner's own money are not profit.",
      "ভ্যাট ছাড়া। আদায় করা টাকা, ঋণ ও মালিকের নিজের টাকা লাভ নয়।",
    ),
    needs: ["accounts.view", "profit.view"],
    period: "range",
    columns: [
      column("account", "What", "বিবরণ", "text", { labels: statementLabels, link: true, width: 40 }),
      column("amount", "Amount", "টাকা", "money"),
    ],
    onePage: true,
    rows: async (auth, query) => {
      const { sections } = await getProfitAndLoss(auth, query);
      return sections.flatMap(({ accounts, label, value }): ReportRow[] => [
        ...accounts.map((account) => ({
          values: { account: account.name, amount: moneyText(account.result) },
          link: { type: "journals", id: journals(query) + account.id },
        })),
        { values: { account: label, amount: moneyText(value) }, strong: true },
      ]);
    },
  },
  {
    key: "income-expense",
    group: "finance",
    title: text("Income and expenses", "আয় ও খরচ"),
    note: text(
      "Straight from the books. The cost of the goods that were sold is an expense as well.",
      "সরাসরি হিসাবের খাতা থেকে। বিক্রি হওয়া পণ্যের খরচও এতে ধরা আছে।",
    ),
    needs: ["accounts.view", "profit.view"],
    period: "range",
    by: resultGroupings({} as ReportQuery).map(({ key, label }) => ({ key, label })),
    columns: (query) => [
      ...findGrouping(resultGroupings(query), query).columns,
      amount("income", "Income", "আয়"),
      amount("expense", "Expenses", "খরচ"),
      amount("result", "Result", "ফলাফল"),
    ],
    sort: (query) => findGrouping(resultGroupings(query), query).sort,
    sql: (auth, query) => {
      const grouping = findGrouping(resultGroupings(query), query);
      return sql`
        SELECT ${grouping.select},
          coalesce(sum(l.credit - l.debit) FILTER (WHERE a.type = 'INCOME'), 0) AS income,
          coalesce(sum(l.debit - l.credit) FILTER (WHERE a.type = 'EXPENSE'), 0) AS expense,
          sum(l.credit - l.debit) AS result, ${linkOf(grouping)}
        FROM erp.journal_lines l
        JOIN erp.journal_entries e ON e.company_id = l.company_id AND e.id = l.entry_id
        JOIN erp.accounts a ON a.company_id = l.company_id AND a.id = l.account_id
        WHERE l.company_id = ${auth.companyId}::uuid AND a.type IN ('INCOME', 'EXPENSE')
          AND ${between(sql`e.date`, query)}
        GROUP BY ${grouping.groupBy}`;
    },
  },
  {
    key: "trial-balance",
    group: "finance",
    title: text("Trial balance", "রেওয়ামিল"),
    note: text(
      "Both sides are always the same. The balance before is above zero on the debit side.",
      "দুই পাশ সবসময় সমান। আগের ব্যালেন্স ডেবিটের দিকে হলে শূন্যের উপরে।",
    ),
    // It shows income and costs, so it tells the profit as well.
    needs: ["accounts.view", "profit.view"],
    period: "range",
    columns: [
      codeColumn,
      accountColumn,
      amount("opening", "Balance before", "আগের ব্যালেন্স"),
      amount("debit", "Debit", "ডেবিট"),
      amount("credit", "Credit", "ক্রেডিট"),
      amount("debit_balance", "Debit balance", "ডেবিট ব্যালেন্স"),
      amount("credit_balance", "Credit balance", "ক্রেডিট ব্যালেন্স"),
    ],
    sort: () => ({ key: "code", order: "asc" }),
    sql: (auth, query) => sql`
      SELECT code, account, opening, debit, credit, greatest(closing, 0) AS debit_balance,
        greatest(-closing, 0) AS credit_balance, 'journals' AS link_type,
        ${journals(query)} || id AS link_id
      FROM (
        SELECT a.id, a.code, ${accountName} AS account,
          coalesce(sum(l.debit - l.credit) FILTER (WHERE e.date < ${query.from}::date), 0) AS opening,
          coalesce(sum(l.debit) FILTER (WHERE e.date >= ${query.from}::date), 0) AS debit,
          coalesce(sum(l.credit) FILTER (WHERE e.date >= ${query.from}::date), 0) AS credit,
          sum(l.debit - l.credit) AS closing
        FROM erp.journal_lines l
        JOIN erp.journal_entries e ON e.company_id = l.company_id AND e.id = l.entry_id
        JOIN erp.accounts a ON a.company_id = l.company_id AND a.id = l.account_id
        WHERE l.company_id = ${auth.companyId}::uuid AND e.date <= ${query.to}::date
        GROUP BY a.id, a.code, a.name, a.system_key, a.money_kind
      ) balances WHERE opening <> 0 OR debit <> 0 OR credit <> 0`,
  },
  {
    key: "cash-book",
    group: "finance",
    title: text("Cash and bank book", "ক্যাশ ও ব্যাংক বই"),
    needs: ["accounts.view"],
    period: "range",
    filters: ["accountId"],
    columns: [
      dateColumn,
      column("what", "What", "বিবরণ", "text", { labels: bookLabels, width: 28 }),
      numberColumn,
      column("note", "Note", "নোট", "text", { width: 32 }),
      amount("in", "Money in", "জমা"),
      amount("out", "Money out", "খরচ"),
      column("balance", "Balance", "ব্যালেন্স", "money"),
    ],
    rows: bookRows,
  },
  {
    key: "assets",
    group: "finance",
    title: text("Fixed assets", "স্থায়ী সম্পদ"),
    note: text(
      "What was bought for years of use, at its price. Wear is not taken off.",
      "বহু বছর ব্যবহারের জন্য কেনা জিনিস, কেনা দামে। ক্ষয় বাদ দেওয়া হয়নি।",
    ),
    needs: ["accounts.view"],
    period: "now",
    columns: [
      dateColumn,
      numberColumn,
      column("name", "Asset", "সম্পদ", "text", { width: 34 }),
      { ...accountColumn, link: false },
      column("reference", "Reference", "রেফারেন্স"),
      amount("price", "Price", "দাম"),
    ],
    sort: () => ({ key: "date", order: "asc" }),
    sql: (auth) => sql`
      SELECT v.date, v.number, v.title AS name, ${accountName} AS account, v.reference,
        l.debit AS price, 'voucher' AS link_type, v.id AS link_id
      FROM erp.vouchers v
      JOIN erp.voucher_lines l ON l.company_id = v.company_id AND l.voucher_id = v.id AND l.debit > 0
      JOIN erp.accounts a ON a.company_id = l.company_id AND a.id = l.account_id
      WHERE v.company_id = ${auth.companyId}::uuid AND v.type = 'ASSET' AND v.status = 'POSTED'`,
  },
]);

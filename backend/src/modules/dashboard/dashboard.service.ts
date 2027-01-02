import type { Permission } from "../../config/permissions.js";
import { Prisma } from "../../generated/prisma/client.js";
import type { ItemType } from "../../generated/prisma/enums.js";
import { addDays, today } from "../../lib/dates.js";
import { Decimal, moneyText, quantityText, sum } from "../../lib/money.js";
import { periodOf } from "../../lib/periods.js";
import { prisma } from "../../lib/prisma.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { dealerScope } from "../dealers/dealers.repository.js";
import { listOrdersSchema } from "../orders/orders.schema.js";
import { listOrders } from "../orders/orders.service.js";
import { itemTypes } from "../products/products.schema.js";
import { visibleTypes } from "../products/products.service.js";
import { getFinanceNetProfitSummary, getFinanceSalesSummary } from "../reports/finance-summary.service.js";
import { reportSchema } from "../reports/reports.schema.js";
import { reportByMonth, reportSource, reportTotals } from "../reports/reports.service.js";
import { findProfile } from "../settings/settings.repository.js";
import type { DashboardQuery } from "./dashboard.schema.js";

type Days = { from: string; to: string };

/** The days someone asked for. The financial year of the company runs until today. */
async function daysOf(companyId: string, { period, from, to }: DashboardQuery): Promise<Days> {
  const day = today();
  const month = `${day.slice(0, 7)}-01`;
  if (from || to) {
    const last = to ?? day;
    return { from: from ?? `${last.slice(0, 7)}-01`, to: last };
  }
  if (period === "today") return { from: day, to: day };
  if (period === "lastMonth") return periodOf(addDays(month, -1), "MONTH", 1);
  if (period === "month") return { from: month, to: day };
  const { financialYearStart } = await findProfile(prisma, companyId);
  return { from: periodOf(day, "YEAR", financialYearStart).from, to: day };
}

const usualMonths = 6;
const mostMonths = 12;

/** Whole months for the charts: six up to the last day, or all of a longer time, twelve at most. */
function monthsOf({ from, to }: Days) {
  const [firstYear, firstMonth] = from.split("-").map(Number) as [number, number];
  const [year, month] = to.split("-").map(Number) as [number, number];
  const asked = (year - firstYear) * 12 + month - firstMonth + 1;
  const count = Math.min(Math.max(asked, usualMonths), mostMonths);
  return Array.from({ length: count }, (_, index) =>
    new Date(Date.UTC(year, month - count + index, 1)).toISOString().slice(0, 10),
  );
}

type StockSum = { type: ItemType; unit: string; quantity: string; value?: string };

/** What is in stock of each kind of item, per unit: kilograms and litres are never added up. */
async function findStock(auth: AuthContext) {
  const source = reportSource(auth, "stock", { from: today(), to: today() });
  if (!source) return undefined;
  const seesCost = auth.permissions.includes("cost.view");
  const rows = await prisma.$queryRaw<StockSum[]>`
    SELECT type, unit, sum(closing)::text AS quantity
      ${seesCost ? Prisma.sql`, sum(value)::text AS value` : Prisma.empty}
    FROM (${source}) stock GROUP BY type, unit ORDER BY sum(closing) DESC, unit`;
  return itemTypes.flatMap((type) => {
    const mine = rows.filter((row) => row.type === type);
    if (mine.length === 0) return [];
    const left = mine.filter((row) => !new Decimal(row.quantity).isZero());
    return [
      {
        type,
        // Sold out still says so, in one of the units.
        quantities: (left.length > 0 ? left : mine.slice(0, 1)).map(({ unit, quantity }) => ({
          unit,
          quantity: quantityText(quantity),
        })),
        ...(seesCost && { value: moneyText(sum(mine.map((row) => row.value!))) }),
      },
    ];
  });
}

/** Every cash box and bank with what is in it by now, straight from the books. */
async function findMoney({ companyId }: AuthContext) {
  const rows = await prisma.$queryRaw<{ id: string; name: string; balance: string }[]>`
    SELECT a.id::text, a.name, coalesce(sum(l.debit - l.credit), 0)::text AS balance
    FROM erp.accounts a
    LEFT JOIN erp.journal_lines l ON l.company_id = a.company_id AND l.account_id = a.id
    WHERE a.company_id = ${companyId}::uuid AND a.money_kind IS NOT NULL
    GROUP BY a.id, a.code, a.name, a.is_active
    HAVING a.is_active OR coalesce(sum(l.debit - l.credit), 0) <> 0
    ORDER BY a.code`;
  return rows.map((row) => ({ ...row, balance: moneyText(row.balance) }));
}

/**
 * The business at a glance. Every figure is a sum of a report, and is only there for users who may
 * open that report. So the dashboard, the reports and the books always say the same.
 */
export async function getDashboard(auth: AuthContext, query: DashboardQuery) {
  const { companyId } = auth;
  const when = <T>(permission: Permission, find: () => Promise<T>) =>
    auth.permissions.includes(permission) ? find() : undefined;

  const days = await daysOf(companyId, query);
  const daysQuery = reportSchema.parse({ from: days.from, to: days.to });
  const now = { from: today(), to: today() };
  const todayQuery = reportSchema.parse({ from: now.from, to: now.to });
  const months = monthsOf(days);
  const charted = { from: months[0]!, to: periodOf(days.to, "MONTH", 1).to };

  const mayOrderStats =
    auth.permissions.includes("orders.view") && auth.permissions.includes("invoices.view");
  const mayNetProfit =
    auth.permissions.includes("accounts.view") &&
    auth.permissions.includes("profit.view") &&
    (auth.permissions.includes("orders.view") || auth.permissions.includes("invoices.view"));

  const [
    products,
    dealers,
    sales,
    salesToday,
    collections,
    collectionsToday,
    dues,
    result,
    salesBy,
    collectionsBy,
    resultBy,
    stock,
    money,
    orders,
    financeSales,
    financeSalesToday,
    financeNetProfit,
  ] = await Promise.all([
    when("products.view", () =>
      prisma.item.count({
        where: { companyId, isActive: true, type: { in: visibleTypes(auth) } },
      }),
    ),
    when("dealers.view", () =>
      prisma.dealer.count({ where: { AND: [dealerScope(auth), { isActive: true }] } }),
    ),
    reportTotals(auth, "sales", days),
    reportTotals(auth, "sales", now),
    reportTotals(auth, "collections", days),
    reportTotals(auth, "collections", now),
    reportTotals(auth, "dues", now),
    reportTotals(auth, "income-expense", days),
    reportByMonth(auth, "sales", charted),
    reportByMonth(auth, "collections", charted),
    reportByMonth(auth, "income-expense", charted),
    findStock(auth),
    when("accounts.view", () => findMoney(auth)),
    when("orders.view", () => listOrders(auth, listOrdersSchema.parse({ pageSize: 5 }))),
    mayOrderStats ? getFinanceSalesSummary(auth, daysQuery) : undefined,
    mayOrderStats ? getFinanceSalesSummary(auth, todayQuery) : undefined,
    mayNetProfit ? getFinanceNetProfitSummary(auth, daysQuery) : undefined,
  ]);

  const financeMonthBy = new Map(
    (financeSales?.monthly ?? []).map((entry) => [entry.month, entry]),
  );
  const netMonthBy = new Map(
    (financeNetProfit?.monthly ?? []).map((entry) => [entry.month, entry]),
  );

  const nothing = "0.00";
  return {
    ...days,
    products,
    dealers,
    sales: sales && { net: sales.net!, today: salesToday!.net! },
    collections: collections && {
      received: collections.received!,
      today: collectionsToday!.received!,
    },
    dues: dues && {
      due: dues.due!,
      overdue: moneyText(new Decimal(dues.due!).minus(dues.current!)),
      advance: dues.advance!,
    },
    result: result && { income: result.income!, expense: result.expense!, profit: result.result! },
    ...(financeSales?.orders && {
      orderSales: {
        total: financeSales.orders.active.total,
        today: financeSalesToday?.orders?.active.total ?? nothing,
        paid: financeSales.orders.active.paid,
        due: financeSales.orders.active.due,
        count: financeSales.orders.active.count,
        processingCount: financeSales.orders.processing.count,
        completeCount: financeSales.orders.complete.count,
        orderedQty: financeSales.orders.totalQty,
        ...(financeSales.orders.cost !== undefined && {
          productionCost: financeSales.orders.cost,
        }),
        ...(financeSales.orders.profit !== undefined && {
          salesProfit: financeSales.orders.profit,
          salesMarginPercent: financeSales.orders.marginPercent ?? null,
        }),
      },
      orderMonthly: months.map((month) => {
        const fm = financeMonthBy.get(month);
        const nm = netMonthBy.get(month);
        return {
          month,
          orderSales: fm?.orderTotal ?? nothing,
          paid: fm?.paid ?? nothing,
          ...(financeNetProfit && {
            salesProfit: nm?.salesProfit ?? nothing,
            expenses: nm?.expenses ?? nothing,
            netProfit: nm?.netProfit ?? nothing,
          }),
        };
      }),
    }),
    ...(financeNetProfit && {
      netProfit: {
        salesProfit: financeNetProfit.salesProfit,
        otherIncome: financeNetProfit.otherIncome,
        officeExpenses: financeNetProfit.officeExpensesTotal,
        salaries: financeNetProfit.salariesTotal,
        totalExpenses: financeNetProfit.totalExpenses,
        netProfit: financeNetProfit.netProfit,
        netMarginPercent: financeNetProfit.netMarginPercent,
      },
    }),
    months: months.map((month) => ({
      month,
      ...(salesBy && { sales: salesBy.get(month)?.net ?? nothing }),
      ...(collectionsBy && { collections: collectionsBy.get(month)?.received ?? nothing }),
      ...(resultBy && {
        income: resultBy.get(month)?.income ?? nothing,
        expense: resultBy.get(month)?.expense ?? nothing,
      }),
    })),
    stock,
    money,
    orders: orders?.data,
  };
}

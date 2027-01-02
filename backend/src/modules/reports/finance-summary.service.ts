import { Prisma } from "../../generated/prisma/client.js";
import { AppError } from "../../lib/errors.js";
import { Decimal, moneyText, roundMoney } from "../../lib/money.js";
import { periodOf } from "../../lib/periods.js";
import { prisma } from "../../lib/prisma.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { salesFacts } from "./definitions/sales.js";
import { loadEnrichedOrders, summarizeEnrichedOrders } from "./order-sales.service.js";
import { between } from "./parts.js";
import { costOfOrderLine, loadReadyProductsCost, summarizeReadyProducts } from "./ready-products-cost.service.js";
import type { ReportQuery } from "./reports.schema.js";

const { sql } = Prisma;

const usualMonths = 6;
const mostMonths = 12;

/** Whole months for trend charts: 6 up to `to`, up to 12 for longer ranges. */
function chartMonths(from: string, to: string) {
  const [firstYear, firstMonth] = from.split("-").map(Number) as [number, number];
  const [year, month] = to.split("-").map(Number) as [number, number];
  const asked = (year - firstYear) * 12 + month - firstMonth + 1;
  const count = Math.min(Math.max(asked, usualMonths), mostMonths);
  const months = Array.from({ length: count }, (_, index) =>
    new Date(Date.UTC(year, month - count + index, 1)).toISOString().slice(0, 10),
  );
  return {
    months,
    chartFrom: months[0]!,
    chartTo: periodOf(to, "MONTH", 1).to,
    truncated: asked > mostMonths,
  };
}

const pct = (part: Decimal, whole: Decimal): string | null =>
  whole.gt(0) ? roundMoney(part.times(100).dividedBy(whole)).toFixed(2) : null;

const matches = (a: Decimal, b: Decimal) => a.equals(b);

type SalesAgg = {
  invoices: string;
  gross_sales: string;
  discount: string;
  returns: string;
  net_sales: string;
  tax: string;
  transport: string;
  cost: string;
};

type SalesMonthRow = {
  month: string;
  net_sales: string;
};

type LedgerSalesRow = {
  net_sales: string;
  tax: string;
  transport: string;
  cost: string;
};

/**
 * Order-based Sales Report summary (Processing + Complete orders as active sales, Cancelled separate),
 * alongside posted Invoices & GL ledger reconciliation so accounting stays transparent.
 */
export async function getFinanceSalesSummary(auth: AuthContext, query: ReportQuery) {
  const { companyId, permissions } = auth;
  const seesOrders = permissions.includes("orders.view");
  const seesInvoices = permissions.includes("invoices.view");
  if (!seesOrders && !seesInvoices) {
    throw new AppError(403, "FORBIDDEN", "Needs permission orders.view or invoices.view");
  }
  const seesCost = permissions.includes("cost.view");
  const seesProfit = permissions.includes("profit.view");
  const unfiltered =
    !query.dealerId && !query.salesExecutiveId && !query.territoryId && !query.itemId;
  const checkLedger = seesInvoices && seesProfit && unfiltered;

  const chart = chartMonths(query.from, query.to);
  const chartQuery: ReportQuery = { ...query, from: chart.chartFrom, to: chart.chartTo };

  const [periodOrders, chartOrders, totalsRows, ledgerRows, invoicedMonths] = await Promise.all([
    seesOrders ? loadEnrichedOrders(auth, query) : undefined,
    seesOrders ? loadEnrichedOrders(auth, chartQuery) : undefined,
    seesInvoices
      ? prisma.$queryRaw<SalesAgg[]>`
          SELECT
            count(DISTINCT f.invoice_id) FILTER (WHERE f.sold > 0)::text AS invoices,
            coalesce(sum(f.sales), 0)::text AS gross_sales,
            coalesce(sum(f.discount), 0)::text AS discount,
            coalesce(sum(f.returns), 0)::text AS returns,
            coalesce(sum(f.sales - f.discount - f.returns), 0)::text AS net_sales,
            coalesce(sum(f.tax), 0)::text AS tax,
            coalesce(sum(f.transport), 0)::text AS transport,
            coalesce(sum(f.cost), 0)::text AS cost
          FROM (${salesFacts(auth, query)}) f`
      : undefined,
    checkLedger
      ? prisma.$queryRaw<LedgerSalesRow[]>`
          SELECT
            coalesce(sum(l.credit - l.debit) FILTER (
              WHERE a.system_key IN ('sales', 'salesDiscounts', 'salesReturns')
            ), 0)::text AS net_sales,
            coalesce(sum(l.credit - l.debit) FILTER (
              WHERE a.system_key = 'outputTax'
            ), 0)::text AS tax,
            coalesce(sum(l.credit - l.debit) FILTER (
              WHERE a.system_key = 'transportIncome'
            ), 0)::text AS transport,
            coalesce(sum(l.debit - l.credit) FILTER (
              WHERE a.system_key = 'costOfSales'
            ), 0)::text AS cost
          FROM erp.journal_lines l
          JOIN erp.journal_entries e ON e.company_id = l.company_id AND e.id = l.entry_id
          JOIN erp.accounts a ON a.company_id = l.company_id AND a.id = l.account_id
          WHERE l.company_id = ${companyId}::uuid AND ${between(sql`e.date`, query)}`
      : undefined,
    seesInvoices
      ? prisma.$queryRaw<SalesMonthRow[]>`
          SELECT
            date_trunc('month', f.date)::date::text AS month,
            coalesce(sum(f.sales - f.discount - f.returns), 0)::text AS net_sales
          FROM (${salesFacts(auth, chartQuery)}) f
          GROUP BY date_trunc('month', f.date)::date`
      : undefined,
  ]);

  const ordersSummary = periodOrders ? summarizeEnrichedOrders(periodOrders) : null;

  const invRow = totalsRows?.[0];
  const invNet = new Decimal(invRow?.net_sales ?? 0);
  const invTax = new Decimal(invRow?.tax ?? 0);
  const invTransport = new Decimal(invRow?.transport ?? 0);
  const invCost = new Decimal(invRow?.cost ?? 0);
  const invProfit = invNet.minus(invCost);
  const invReturns = new Decimal(invRow?.returns ?? 0);
  const invGross = new Decimal(invRow?.gross_sales ?? 0);
  const invDiscount = new Decimal(invRow?.discount ?? 0);

  const ledger = ledgerRows?.[0];
  const reconciliation = ledger
    ? (() => {
        const ledgerNet = new Decimal(ledger.net_sales);
        const ledgerTax = new Decimal(ledger.tax);
        const ledgerTransport = new Decimal(ledger.transport);
        const ledgerCost = new Decimal(ledger.cost);
        const agrees =
          matches(invNet, ledgerNet) &&
          matches(invTax, ledgerTax) &&
          matches(invTransport, ledgerTransport) &&
          matches(invCost, ledgerCost);
        return {
          agrees,
          rows: [
            { key: "netSales", report: moneyText(invNet), books: moneyText(ledgerNet), difference: moneyText(invNet.minus(ledgerNet)), agrees: matches(invNet, ledgerNet) },
            { key: "tax", report: moneyText(invTax), books: moneyText(ledgerTax), difference: moneyText(invTax.minus(ledgerTax)), agrees: matches(invTax, ledgerTax) },
            { key: "transport", report: moneyText(invTransport), books: moneyText(ledgerTransport), difference: moneyText(invTransport.minus(ledgerTransport)), agrees: matches(invTransport, ledgerTransport) },
            { key: "costOfSales", report: moneyText(invCost), books: moneyText(ledgerCost), difference: moneyText(invCost.minus(ledgerCost)), agrees: matches(invCost, ledgerCost) },
          ],
        };
      })()
    : null;

  const orderMonthTotals = new Map<string, { orderTotal: Decimal; paid: Decimal; due: Decimal }>();
  for (const order of chartOrders ?? []) {
    if (order.displayStatus === "CANCELLED") continue;
    const month = `${order.date.slice(0, 7)}-01`;
    const entry = orderMonthTotals.get(month) ?? {
      orderTotal: new Decimal(0),
      paid: new Decimal(0),
      due: new Decimal(0),
    };
    entry.orderTotal = entry.orderTotal.plus(order.total);
    entry.paid = entry.paid.plus(order.paid);
    entry.due = entry.due.plus(order.due);
    orderMonthTotals.set(month, entry);
  }
  const invoicedMonthMap = new Map((invoicedMonths ?? []).map((entry) => [entry.month, entry.net_sales]));

  const activeTotal = new Decimal(ordersSummary?.active.total ?? 0);
  const activePaid = new Decimal(ordersSummary?.active.paid ?? 0);

  return {
    period: { from: query.from, to: query.to },
    chartPeriod: { from: chart.chartFrom, to: chart.chartTo, truncated: chart.truncated },
    filteredByItem: Boolean(query.itemId),
    orders: ordersSummary
      ? {
          ...ordersSummary,
          collectedPercent: pct(activePaid, activeTotal),
        }
      : null,
    invoiced: seesInvoices
      ? {
          invoices: Number(invRow?.invoices ?? 0),
          grossSales: moneyText(invGross),
          discount: moneyText(invDiscount),
          returns: moneyText(invReturns),
          netSales: moneyText(invNet),
          tax: moneyText(invTax),
          transport: moneyText(invTransport),
          totalBilled: moneyText(invNet.plus(invTax).plus(invTransport)),
          ...(seesCost && { cost: moneyText(invCost) }),
          ...(seesProfit && {
            profit: moneyText(invProfit),
            grossMarginPercent: pct(invProfit, invNet),
          }),
        }
      : null,
    reconciliation,
    monthly: chart.months.map((month) => {
      const om = orderMonthTotals.get(month);
      return {
        month,
        ...(seesOrders && {
          orderTotal: moneyText(om?.orderTotal ?? 0),
          paid: moneyText(om?.paid ?? 0),
          due: moneyText(om?.due ?? 0),
        }),
        ...(seesInvoices && { invoicedNet: moneyText(invoicedMonthMap.get(month) ?? 0) }),
      };
    }),
  };
}

/**
 * Ready Products (`FINISHED_GOOD`) cost & profit/loss summary only — no raw materials or packaging.
 * Uses each product's manufacturing cost (set on product create, optionally updated on stock-in,
 * otherwise inherited from the previous cost) for stock valuation and profit/loss.
 */
export async function getFinanceProductionSummary(auth: AuthContext, query: ReportQuery) {
  const { permissions } = auth;
  if (!permissions.includes("production.view") && !permissions.includes("accounts.view")) {
    throw new AppError(403, "FORBIDDEN", "Needs permission production.view or accounts.view");
  }
  const seesCost = permissions.includes("cost.view");
  const seesProfit = permissions.includes("profit.view");
  const seesOrders = permissions.includes("orders.view");

  const chart = chartMonths(query.from, query.to);
  const [readyRows, chartOrders] = await Promise.all([
    loadReadyProductsCost(auth, query),
    seesOrders
      ? loadEnrichedOrders(auth, { from: chart.chartFrom, to: chart.chartTo, itemId: query.itemId })
      : undefined,
  ]);

  const summary = summarizeReadyProducts(readyRows, seesCost, seesProfit, seesOrders);

  // Build monthly profit/loss trend for Ready products only.
  const unitCostByItem = new Map(
    readyRows.map((row) => [row.id, new Decimal(row.mfgUnitCost ?? 0)]),
  );
  const readyIds = new Set(readyRows.map((row) => row.id));
  const monthBuckets = new Map<string, { sales: Decimal; cost: Decimal }>();
  for (const order of chartOrders ?? []) {
    if (order.displayStatus === "CANCELLED") continue;
    const month = `${order.date.slice(0, 7)}-01`;
    const bucket = monthBuckets.get(month) ?? { sales: new Decimal(0), cost: new Decimal(0) };
    for (const line of order.lines) {
      if (!readyIds.has(line.itemId)) continue;
      const fallback = unitCostByItem.get(line.itemId) ?? new Decimal(0);
      bucket.sales = bucket.sales.plus(line.net);
      bucket.cost = bucket.cost.plus(costOfOrderLine(order, line, fallback));
    }
    monthBuckets.set(month, bucket);
  }

  return {
    period: { from: query.from, to: query.to },
    chartPeriod: { from: chart.chartFrom, to: chart.chartTo, truncated: chart.truncated },
    readyProducts: {
      ...summary,
      rows: readyRows,
    },
    monthly: chart.months.map((month) => {
      const bucket = monthBuckets.get(month);
      const sales = bucket?.sales ?? new Decimal(0);
      const cost = bucket?.cost ?? new Decimal(0);
      return {
        month,
        ...(seesOrders && { salesRevenue: moneyText(sales) }),
        ...(seesCost && seesOrders && { soldMfgCost: moneyText(cost) }),
        ...(seesProfit && seesOrders && { profitLoss: moneyText(sales.minus(cost)) }),
      };
    }),
  };
}

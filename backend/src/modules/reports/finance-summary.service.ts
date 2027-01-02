import { Prisma } from "../../generated/prisma/client.js";
import { AppError } from "../../lib/errors.js";
import { Decimal, moneyText, quantityText, roundMoney } from "../../lib/money.js";
import { periodOf } from "../../lib/periods.js";
import { prisma } from "../../lib/prisma.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { salesFacts } from "./definitions/sales.js";
import { type EnrichedOrder, loadEnrichedOrders, summarizeEnrichedOrders } from "./order-sales.service.js";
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

/**
 * Fallback unit cost per item (used only for legacy orders without locked SalesOrderLine cost
 * or posted InvoiceLine COGS): current weighted-average stock value when > 0, else defaultCost.
 */
async function loadItemFallbackCosts(companyId: string, itemIds: string[]) {
  const map = new Map<string, Decimal>();
  if (itemIds.length === 0) return map;
  const [items, balances] = await Promise.all([
    prisma.item.findMany({
      where: { companyId, id: { in: itemIds } },
      select: { id: true, defaultCost: true },
    }),
    prisma.$queryRaw<{ item_id: string; quantity: string; value: string }[]>`
      SELECT
        item_id::text AS item_id,
        coalesce(sum(quantity), 0)::text AS quantity,
        coalesce(sum(value), 0)::text AS value
      FROM erp.stock_balances
      WHERE company_id = ${companyId}::uuid
        AND item_id IN (${Prisma.join(itemIds.map((id) => sql`${id}::uuid`))})
      GROUP BY item_id`,
  ]);
  const balanceBy = new Map(balances.map((row) => [row.item_id, row]));
  for (const item of items) {
    const bal = balanceBy.get(item.id);
    const qty = new Decimal(bal?.quantity ?? 0);
    const value = new Decimal(bal?.value ?? 0);
    const unit = qty.gt(0) && value.gt(0) ? value.dividedBy(qty) : new Decimal(item.defaultCost);
    map.set(item.id, unit);
  }
  return map;
}

function computeOrderProfit(
  orders: EnrichedOrder[],
  fallbackCosts: Map<string, Decimal>,
  filterItemId?: string,
) {
  let totalQty = new Decimal(0);
  let lineRevenue = new Decimal(0);
  let activeNet = new Decimal(0);
  let totalCost = new Decimal(0);

  for (const order of orders) {
    if (order.displayStatus === "CANCELLED") continue;
    activeNet = activeNet.plus(order.net);
    for (const line of order.lines) {
      if (filterItemId && line.itemId !== filterItemId) continue;
      totalQty = totalQty.plus(line.quantity);
      lineRevenue = lineRevenue.plus(line.net);
      const fallback = fallbackCosts.get(line.itemId) ?? new Decimal(0);
      totalCost = totalCost.plus(costOfOrderLine(order, line, fallback));
    }
  }
  // When unfiltered, use order-level net so order-wide discounts are deducted from profit accurately.
  const revenue = filterItemId ? lineRevenue : activeNet;
  const profit = revenue.minus(totalCost);
  return {
    totalQty,
    revenue,
    cost: totalCost,
    profit,
    marginPercent: pct(profit, revenue),
  };
}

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
  const allItemIds = [
    ...new Set([
      ...(periodOrders ?? []).flatMap((o) => o.lines.map((l) => l.itemId)),
      ...(chartOrders ?? []).flatMap((o) => o.lines.map((l) => l.itemId)),
    ]),
  ];
  const fallbackCosts = seesOrders ? await loadItemFallbackCosts(companyId, allItemIds) : new Map<string, Decimal>();
  const periodProfit = periodOrders
    ? computeOrderProfit(periodOrders, fallbackCosts, query.itemId)
    : null;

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

  const orderMonthTotals = new Map<
    string,
    { orderTotal: Decimal; paid: Decimal; due: Decimal; net: Decimal; lineNet: Decimal; cost: Decimal }
  >();
  for (const order of chartOrders ?? []) {
    if (order.displayStatus === "CANCELLED") continue;
    const month = `${order.date.slice(0, 7)}-01`;
    const entry = orderMonthTotals.get(month) ?? {
      orderTotal: new Decimal(0),
      paid: new Decimal(0),
      due: new Decimal(0),
      net: new Decimal(0),
      lineNet: new Decimal(0),
      cost: new Decimal(0),
    };
    entry.orderTotal = entry.orderTotal.plus(order.total);
    entry.paid = entry.paid.plus(order.paid);
    entry.due = entry.due.plus(order.due);
    entry.net = entry.net.plus(order.net);
    for (const line of order.lines) {
      if (query.itemId && line.itemId !== query.itemId) continue;
      entry.lineNet = entry.lineNet.plus(line.net);
      const fallback = fallbackCosts.get(line.itemId) ?? new Decimal(0);
      entry.cost = entry.cost.plus(costOfOrderLine(order, line, fallback));
    }
    orderMonthTotals.set(month, entry);
  }
  const invoicedMonthMap = new Map((invoicedMonths ?? []).map((entry) => [entry.month, entry.net_sales]));

  const activeTotal = new Decimal(ordersSummary?.active.total ?? 0);
  const activePaid = new Decimal(ordersSummary?.active.paid ?? 0);

  return {
    period: { from: query.from, to: query.to },
    chartPeriod: { from: chart.chartFrom, to: chart.chartTo, truncated: chart.truncated },
    filteredByItem: Boolean(query.itemId),
    orders:
      ordersSummary && periodProfit
        ? {
            ...ordersSummary,
            collectedPercent: pct(activePaid, activeTotal),
            totalQty: quantityText(periodProfit.totalQty),
            ...(seesCost && { cost: moneyText(periodProfit.cost) }),
            ...(seesProfit && {
              profit: moneyText(periodProfit.profit),
              marginPercent: periodProfit.marginPercent,
            }),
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
      const monthRev = om ? (query.itemId ? om.lineNet : om.net) : new Decimal(0);
      const monthCost = om?.cost ?? new Decimal(0);
      return {
        month,
        ...(seesOrders && {
          orderTotal: moneyText(om?.orderTotal ?? 0),
          paid: moneyText(om?.paid ?? 0),
          due: moneyText(om?.due ?? 0),
          ...(seesProfit && { profit: moneyText(monthRev.minus(monthCost)) }),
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

type AccountNetRow = {
  id: string;
  code: string;
  name: string;
  system_key: string | null;
  type: string;
  debit_minus_credit: string;
};

type MonthlyNetRow = {
  month: string;
  other_income: string;
  operating_expense: string;
};

type ExpenseKind = "SALARY" | "OPERATING" | "COMMISSION" | "ADJUSTMENT";

const salesIncomeKeys = new Set(["sales", "salesReturns", "salesDiscounts", "transportIncome"]);

/**
 * Net Profit summary combining:
 *   Order-based Sales Profit (Processing + Complete, net ex-VAT minus production cost)
 *   + Other income (4400-4899, 4900)
 *   - Operating expenses from journal lines (Office rent/party/etc., Salaries 6000, Commissions 6100,
 *     Bank charges 6800, Other expenses 6900, Stock losses 5200, Purchase differences 5300).
 * Excludes `costOfSales` (5000) to avoid double counting with Sales profit, and reports
 * `productionCosts` (5100) separately as an informational note.
 */
export async function getFinanceNetProfitSummary(auth: AuthContext, query: ReportQuery) {
  const { companyId, permissions } = auth;
  if (!permissions.includes("accounts.view")) {
    throw new AppError(403, "FORBIDDEN", "Needs permission accounts.view");
  }
  if (!permissions.includes("profit.view")) {
    throw new AppError(403, "FORBIDDEN", "Needs permission profit.view");
  }
  const seesOrders = permissions.includes("orders.view");
  const seesInvoices = permissions.includes("invoices.view");
  if (!seesOrders && !seesInvoices) {
    throw new AppError(403, "FORBIDDEN", "Needs permission orders.view or invoices.view");
  }

  const chart = chartMonths(query.from, query.to);
  const chartQuery: ReportQuery = { ...query, from: chart.chartFrom, to: chart.chartTo };

  const [periodOrders, chartOrders, periodAccounts, monthlyLedger] = await Promise.all([
    seesOrders ? loadEnrichedOrders(auth, { from: query.from, to: query.to }) : undefined,
    seesOrders ? loadEnrichedOrders(auth, { from: chart.chartFrom, to: chart.chartTo }) : undefined,
    prisma.$queryRaw<AccountNetRow[]>`
      SELECT
        a.id::text AS id,
        a.code,
        a.name,
        a.system_key,
        a.type::text AS type,
        coalesce(sum(l.debit - l.credit), 0)::text AS debit_minus_credit
      FROM erp.journal_lines l
      JOIN erp.journal_entries e ON e.company_id = l.company_id AND e.id = l.entry_id
      JOIN erp.accounts a ON a.company_id = l.company_id AND a.id = l.account_id
      WHERE l.company_id = ${companyId}::uuid
        AND a.type IN ('INCOME', 'EXPENSE')
        AND ${between(sql`e.date`, query)}
      GROUP BY a.id, a.code, a.name, a.system_key, a.type
      ORDER BY a.code ASC`,
    prisma.$queryRaw<MonthlyNetRow[]>`
      SELECT
        date_trunc('month', e.date)::date::text AS month,
        coalesce(sum(l.credit - l.debit) FILTER (
          WHERE a.type = 'INCOME'
            AND (a.system_key IS NULL OR a.system_key = 'otherIncome')
        ), 0)::text AS other_income,
        coalesce(sum(l.debit - l.credit) FILTER (
          WHERE a.type = 'EXPENSE'
            AND (a.system_key IS NULL OR a.system_key NOT IN ('costOfSales', 'productionCosts'))
        ), 0)::text AS operating_expense
      FROM erp.journal_lines l
      JOIN erp.journal_entries e ON e.company_id = l.company_id AND e.id = l.entry_id
      JOIN erp.accounts a ON a.company_id = l.company_id AND a.id = l.account_id
      WHERE l.company_id = ${companyId}::uuid
        AND a.type IN ('INCOME', 'EXPENSE')
        AND ${between(sql`e.date`, chartQuery)}
      GROUP BY date_trunc('month', e.date)::date`,
  ]);

  const allItemIds = [
    ...new Set([
      ...(periodOrders ?? []).flatMap((o) => o.lines.map((l) => l.itemId)),
      ...(chartOrders ?? []).flatMap((o) => o.lines.map((l) => l.itemId)),
    ]),
  ];
  const fallbackCosts = seesOrders
    ? await loadItemFallbackCosts(companyId, allItemIds)
    : new Map<string, Decimal>();

  const orderProfit = periodOrders ? computeOrderProfit(periodOrders, fallbackCosts) : null;

  let booksNetSales = new Decimal(0);
  let booksCogs = new Decimal(0);
  let productionOverhead = new Decimal(0);
  let otherIncome = new Decimal(0);
  let salariesTotal = new Decimal(0);
  let commissionsTotal = new Decimal(0);
  let officeExpensesTotal = new Decimal(0);
  let adjustmentsTotal = new Decimal(0);

  const rawExpenseRows: {
    accountId: string;
    code: string;
    name: string;
    systemKey: string | null;
    kind: ExpenseKind;
    amount: Decimal;
  }[] = [];
  const otherIncomeRows: {
    accountId: string;
    code: string;
    name: string;
    systemKey: string | null;
    amount: string;
  }[] = [];

  for (const row of periodAccounts) {
    const netDebit = new Decimal(row.debit_minus_credit);
    if (netDebit.isZero()) continue;
    if (row.type === "INCOME") {
      const creditNet = netDebit.negated();
      if (row.system_key && salesIncomeKeys.has(row.system_key)) {
        booksNetSales = booksNetSales.plus(creditNet);
      } else {
        otherIncome = otherIncome.plus(creditNet);
        otherIncomeRows.push({
          accountId: row.id,
          code: row.code,
          name: row.name,
          systemKey: row.system_key,
          amount: moneyText(creditNet),
        });
      }
      continue;
    }

    // EXPENSE
    if (row.system_key === "costOfSales") {
      booksCogs = booksCogs.plus(netDebit);
      continue;
    }
    if (row.system_key === "productionCosts") {
      productionOverhead = productionOverhead.plus(netDebit);
      continue;
    }
    let kind: ExpenseKind = "OPERATING";
    if (row.system_key === "salaries") {
      kind = "SALARY";
      salariesTotal = salariesTotal.plus(netDebit);
    } else if (row.system_key === "commissions") {
      kind = "COMMISSION";
      commissionsTotal = commissionsTotal.plus(netDebit);
    } else if (row.system_key === "stockLosses" || row.system_key === "purchaseDifferences") {
      kind = "ADJUSTMENT";
      adjustmentsTotal = adjustmentsTotal.plus(netDebit);
    } else {
      officeExpensesTotal = officeExpensesTotal.plus(netDebit);
    }
    rawExpenseRows.push({
      accountId: row.id,
      code: row.code,
      name: row.name,
      systemKey: row.system_key,
      kind,
      amount: netDebit,
    });
  }

  const totalExpenses = salariesTotal
    .plus(commissionsTotal)
    .plus(officeExpensesTotal)
    .plus(adjustmentsTotal);

  const salesRevenue = orderProfit ? orderProfit.revenue : booksNetSales;
  const productionCost = orderProfit ? orderProfit.cost : booksCogs;
  const salesProfit = orderProfit ? orderProfit.profit : booksNetSales.minus(booksCogs);
  const netProfit = salesProfit.plus(otherIncome).minus(totalExpenses);
  const booksGrossProfit = booksNetSales.minus(booksCogs);
  const booksNetProfit = booksGrossProfit.plus(otherIncome).minus(totalExpenses);

  const expenseRows = rawExpenseRows
    .sort((a, b) => b.amount.comparedTo(a.amount))
    .map((row) => ({
      accountId: row.accountId,
      code: row.code,
      name: row.name,
      systemKey: row.systemKey,
      kind: row.kind,
      amount: moneyText(row.amount),
      sharePercent: pct(row.amount, totalExpenses),
    }));

  // Monthly trend combining order-based sales profit with ledger income/expenses.
  const orderMonthProfit = new Map<string, Decimal>();
  for (const order of chartOrders ?? []) {
    if (order.displayStatus === "CANCELLED") continue;
    const month = `${order.date.slice(0, 7)}-01`;
    let orderCost = new Decimal(0);
    for (const line of order.lines) {
      const fallback = fallbackCosts.get(line.itemId) ?? new Decimal(0);
      orderCost = orderCost.plus(costOfOrderLine(order, line, fallback));
    }
    orderMonthProfit.set(
      month,
      (orderMonthProfit.get(month) ?? new Decimal(0)).plus(order.net.minus(orderCost)),
    );
  }
  const ledgerMonthMap = new Map(monthlyLedger.map((entry) => [entry.month, entry]));

  return {
    period: { from: query.from, to: query.to },
    chartPeriod: { from: chart.chartFrom, to: chart.chartTo, truncated: chart.truncated },
    basis: seesOrders ? ("ORDERS" as const) : ("BOOKS" as const),
    salesRevenue: moneyText(salesRevenue),
    productionCost: moneyText(productionCost),
    salesProfit: moneyText(salesProfit),
    salesMarginPercent: pct(salesProfit, salesRevenue),
    orderedQty: quantityText(orderProfit?.totalQty ?? 0),
    otherIncome: moneyText(otherIncome),
    salariesTotal: moneyText(salariesTotal),
    officeExpensesTotal: moneyText(officeExpensesTotal),
    commissionsTotal: moneyText(commissionsTotal),
    adjustmentsTotal: moneyText(adjustmentsTotal),
    totalExpenses: moneyText(totalExpenses),
    netProfit: moneyText(netProfit),
    netMarginPercent: pct(netProfit, salesRevenue),
    productionOverhead: moneyText(productionOverhead),
    ...(seesInvoices && {
      books: {
        netSales: moneyText(booksNetSales),
        costOfSales: moneyText(booksCogs),
        grossProfit: moneyText(booksGrossProfit),
        netProfit: moneyText(booksNetProfit),
      },
    }),
    expenseRows,
    otherIncomeRows,
    monthly: chart.months.map((month) => {
      const lm = ledgerMonthMap.get(month);
      const sp = orderMonthProfit.get(month) ?? new Decimal(0);
      const oi = new Decimal(lm?.other_income ?? 0);
      const exp = new Decimal(lm?.operating_expense ?? 0);
      return {
        month,
        salesProfit: moneyText(sp),
        expenses: moneyText(exp),
        netProfit: moneyText(sp.plus(oi).minus(exp)),
      };
    }),
  };
}

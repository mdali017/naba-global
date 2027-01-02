import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import type { AmountText } from "@/lib/formatters";

export type LedgerCheckRow = {
  key: string;
  report: AmountText;
  books: AmountText;
  difference: AmountText;
  agrees: boolean;
};

export type OrderBucket = {
  count: number;
  gross: AmountText;
  discount: AmountText;
  net: AmountText;
  tax: AmountText;
  transport: AmountText;
  total: AmountText;
  paid: AmountText;
  due: AmountText;
};

export type FinanceSalesSummary = {
  period: { from: string; to: string };
  chartPeriod: { from: string; to: string; truncated: boolean };
  filteredByItem: boolean;
  orders: {
    totalCount: number;
    totalValue: AmountText;
    active: OrderBucket;
    processing: OrderBucket;
    complete: OrderBucket;
    cancelled: OrderBucket;
    invoicedCount: number;
    uninvoicedCount: number;
    uninvoicedValue: AmountText;
    collectedPercent: AmountText | null;
    totalQty: AmountText;
    cost?: AmountText;
    profit?: AmountText;
    marginPercent?: AmountText | null;
  } | null;
  invoiced: {
    invoices: number;
    grossSales: AmountText;
    discount: AmountText;
    returns: AmountText;
    netSales: AmountText;
    tax: AmountText;
    transport: AmountText;
    totalBilled: AmountText;
    cost?: AmountText;
    profit?: AmountText;
    grossMarginPercent?: AmountText | null;
  } | null;
  reconciliation: { agrees: boolean; rows: LedgerCheckRow[] } | null;
  monthly: {
    month: string;
    orderTotal?: AmountText;
    paid?: AmountText;
    due?: AmountText;
    profit?: AmountText;
    invoicedNet?: AmountText;
  }[];
};

export type ReadyProductCostRow = {
  id: string;
  sku: string;
  item: string;
  unit: string;
  isActive: boolean;
  stockInQty: AmountText;
  stockQty: AmountText;
  availableQty: AmountText;
  dealerPrice: AmountText;
  soldQty?: AmountText;
  salesRevenue?: AmountText;
  mfgUnitCost?: AmountText;
  costBasis?: "AVERAGE" | "MFG" | "NONE";
  latestMfgCost?: AmountText;
  ledgerStockValue?: AmountText;
  stockInCost?: AmountText;
  totalMfgCost?: AmountText;
  stockAtDealerPrice?: AmountText;
  soldMfgCost?: AmountText;
  unitMargin?: AmountText | null;
  expectedStockProfit?: AmountText;
  profitLoss?: AmountText;
};

export type FinanceProductionSummary = {
  period: { from: string; to: string };
  chartPeriod: { from: string; to: string; truncated: boolean };
  readyProducts: {
    totalCount: number;
    withStockCount: number;
    stockedInPeriodCount: number;
    salesRevenue?: AmountText;
    stockInCost?: AmountText;
    totalMfgCost?: AmountText;
    stockAtDealerPrice?: AmountText;
    ledgerStockValue?: AmountText;
    ledgerDiffers?: boolean;
    soldMfgCost?: AmountText;
    expectedStockProfit?: AmountText;
    profitLoss?: AmountText;
    profitMarginPercent?: AmountText | null;
    rows: ReadyProductCostRow[];
  };
  monthly: {
    month: string;
    salesRevenue?: AmountText;
    soldMfgCost?: AmountText;
    profitLoss?: AmountText;
  }[];
};

export type NetProfitExpenseRow = {
  accountId: string;
  code: string;
  name: string;
  systemKey: string | null;
  kind: "SALARY" | "OPERATING" | "COMMISSION" | "ADJUSTMENT";
  amount: AmountText;
  sharePercent: AmountText | null;
};

export type FinanceNetProfitSummary = {
  period: { from: string; to: string };
  chartPeriod: { from: string; to: string; truncated: boolean };
  basis: "ORDERS" | "BOOKS";
  salesRevenue: AmountText;
  productionCost: AmountText;
  salesProfit: AmountText;
  salesMarginPercent: AmountText | null;
  orderedQty: AmountText;
  otherIncome: AmountText;
  salariesTotal: AmountText;
  officeExpensesTotal: AmountText;
  commissionsTotal: AmountText;
  adjustmentsTotal: AmountText;
  totalExpenses: AmountText;
  netProfit: AmountText;
  netMarginPercent: AmountText | null;
  productionOverhead: AmountText;
  books?: {
    netSales: AmountText;
    costOfSales: AmountText;
    grossProfit: AmountText;
    netProfit: AmountText;
  };
  expenseRows: NetProfitExpenseRow[];
  otherIncomeRows: {
    accountId: string;
    code: string;
    name: string;
    systemKey: string | null;
    amount: AmountText;
  }[];
  monthly: {
    month: string;
    salesProfit: AmountText;
    expenses: AmountText;
    netProfit: AmountText;
  }[];
};

export function useFinanceSalesSummary(query: string) {
  return useQuery({
    queryKey: ["reports", "finance-sales", "summary", query],
    queryFn: () => api<FinanceSalesSummary>(`/reports/finance-sales/summary?${query}`),
    placeholderData: keepPreviousData,
  });
}

export function useFinanceNetProfitSummary(query: string) {
  return useQuery({
    queryKey: ["reports", "finance-net-profit", "summary", query],
    queryFn: () => api<FinanceNetProfitSummary>(`/reports/finance-net-profit/summary?${query}`),
    placeholderData: keepPreviousData,
  });
}

export function useFinanceProductionSummary(query: string) {
  return useQuery({
    queryKey: ["reports", "finance-production", "summary", query],
    queryFn: () => api<FinanceProductionSummary>(`/reports/finance-production/summary?${query}`),
    placeholderData: keepPreviousData,
  });
}

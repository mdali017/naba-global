import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { Order } from "@/features/orders/api";
import type { ItemType } from "@/features/products/api";
import { api } from "@/lib/api-client";
import type { AmountText } from "@/lib/formatters";
import { pickParams } from "@/lib/use-list-params";

export const periods = ["today", "month", "lastMonth", "year"] as const;

/** Only what the user may see is there. A month without a posting has zeros. */
export type MonthFigures = {
  /** First day of the month. */
  month: string;
  sales?: AmountText;
  collections?: AmountText;
  income?: AmountText;
  expense?: AmountText;
};

export type StockSum = {
  type: ItemType;
  quantities: { unit: string; quantity: AmountText }[];
  value?: AmountText;
};

/** Figures the user may not see are left out by the API. */
export type OrderMonthlyPoint = {
  month: string;
  orderSales: AmountText;
  paid: AmountText;
  salesProfit?: AmountText;
  expenses?: AmountText;
  netProfit?: AmountText;
};

export type Dashboard = {
  from: string;
  to: string;
  products?: number;
  dealers?: number;
  sales?: { net: AmountText; today: AmountText };
  collections?: { received: AmountText; today: AmountText };
  dues?: { due: AmountText; overdue: AmountText; advance: AmountText };
  result?: { income: AmountText; expense: AmountText; profit: AmountText };
  orderSales?: {
    total: AmountText;
    today: AmountText;
    paid: AmountText;
    due: AmountText;
    count: number;
    processingCount: number;
    completeCount: number;
    orderedQty: AmountText;
    productionCost?: AmountText;
    salesProfit?: AmountText;
    salesMarginPercent?: AmountText | null;
  };
  netProfit?: {
    salesProfit: AmountText;
    otherIncome: AmountText;
    officeExpenses: AmountText;
    salaries: AmountText;
    totalExpenses: AmountText;
    netProfit: AmountText;
    netMarginPercent: AmountText | null;
  };
  orderMonthly?: OrderMonthlyPoint[];
  months: MonthFigures[];
  stock?: StockSum[];
  money?: { id: string; name: string; balance: AmountText }[];
  orders?: Order[];
};

export function useDashboard(params: URLSearchParams, enabled: boolean) {
  const query = pickParams(params, ["period", "from", "to"]);
  return useQuery({
    queryKey: ["dashboard", query],
    queryFn: () => api<Dashboard>(`/dashboard?${query}`),
    enabled,
    placeholderData: keepPreviousData,
  });
}

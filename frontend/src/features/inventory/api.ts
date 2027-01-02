import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import type { DocumentStatus } from "@/components/shared/document-status-badge";
import type { ItemType } from "@/features/products/api";
import { api, apiPage } from "@/lib/api-client";
import { documentApi } from "@/lib/document-api";
import type { AmountText } from "@/lib/formatters";
import { pickParams } from "@/lib/use-list-params";

/** Values are missing for users who may not see costs. */
export type StockRow = {
  id: string;
  sku: string;
  name: string;
  type: ItemType;
  size: string | null;
  shade: string | null;
  unit: string;
  minStock: AmountText;
  quantity: AmountText;
  reserved: AmountText;
  available: AmountText;
  isLow: boolean;
  processingOrders: number;
  processingQuantity: AmountText;
  value?: AmountText;
  averageCost?: AmountText;
  defaultCost?: AmountText;
};

const stockParams = ["search", "type", "categoryId", "low", "sort", "order"];

export function useStock(params: URLSearchParams) {
  const query = pickParams(params, [...stockParams, "page"]);
  return useQuery({
    queryKey: ["inventory", "stock", query],
    queryFn: () => apiPage<StockRow>(`/inventory?${query}`),
    placeholderData: keepPreviousData,
  });
}

export function useStockExportPath(params: URLSearchParams) {
  const query = new URLSearchParams(pickParams(params, stockParams));
  query.set("language", useLocale());
  return `/inventory/export?${query}`;
}

export type StockSummary = {
  totalProducts: number;
  inStockCount: number;
  lowStockCount: number;
  outOfStockCount: number;
  totalQuantity: AmountText;
  totalValue?: AmountText;
};

export function useStockSummary(type: string | null) {
  const query = type ? `?type=${encodeURIComponent(type)}` : "";
  return useQuery({
    queryKey: ["inventory", "summary", type ?? ""],
    queryFn: () => api<StockSummary>(`/inventory/summary${query}`),
    placeholderData: keepPreviousData,
  });
}

export type SetStockInput = {
  id: string;
  itemId: string;
  quantity: string;
  unitCost?: string;
  reason?: string;
};

export function useSetStock() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: SetStockInput) =>
      api<{ id: string | null; number: string | null; changed: boolean }>("/inventory/set-stock", {
        method: "POST",
        body,
      }),
    onSuccess: () => void queryClient.invalidateQueries(),
  });
}

export type Movement = {
  id: string;
  date: string;
  kind: string;
  sourceType: string;
  /** Null when it belongs to a dealer of someone else. */
  sourceId: string | null;
  sourceNumber: string | null;
  isReversal: boolean;
  quantity: AmountText;
  balance: AmountText;
  value?: AmountText;
  balanceValue?: AmountText;
};

export type StockCard = {
  item: {
    id: string;
    sku: string;
    name: string;
    unit: { name: string };
    minStock: AmountText;
    stock: { quantity: AmountText; reserved: AmountText; available: AmountText };
  };
  opening: AmountText;
  stockIn: AmountText;
  stockOut: AmountText;
  closing: AmountText;
  closingValue?: AmountText;
  movements: Movement[];
};

/** One page of the card, with the totals of the whole period. */
export function useStockCard(itemId: string, params: URLSearchParams) {
  const query = pickParams(params, ["from", "to", "page"]);
  return useQuery({
    queryKey: ["inventory", "card", itemId, query],
    queryFn: () => fetchCard(`/inventory/card/${itemId}?${query}`),
    placeholderData: keepPreviousData,
  });
}

async function fetchCard(path: string) {
  // The card is one object with a page of movements in it.
  const { rows, ...meta } = await apiPage<never>(path);
  return { card: rows as unknown as StockCard, ...meta };
}

export const adjustmentTypes = ["COUNT", "WRITE_OFF", "OPENING"] as const;
export type AdjustmentType = (typeof adjustmentTypes)[number];

export type Adjustment = {
  id: string;
  number: string;
  type: AdjustmentType;
  date: string;
  reason: string;
  status: DocumentStatus;
  items: number;
  value?: AmountText;
};

export type AdjustmentLine = {
  id: string;
  item: { id: string; sku: string; name: string; unit: { name: string } };
  quantity: AmountText;
  /** For a count: what the system said at that moment. */
  systemQuantity: AmountText | null;
  difference: AmountText | null;
  unitCost?: AmountText | null;
  value?: AmountText;
};

export type AdjustmentDetail = Omit<Adjustment, "items"> & { lines: AdjustmentLine[] };

export type AdjustmentInput = {
  type: AdjustmentType;
  date: string;
  reason: string;
  lines: { itemId: string; quantity: string; unitCost?: string }[];
};

export const adjustmentsApi = documentApi<Adjustment, AdjustmentDetail, AdjustmentInput>(
  "inventory/adjustments",
  ["type"],
);

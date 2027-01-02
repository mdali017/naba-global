import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { DocumentStatus } from "@/components/shared/document-status-badge";
import type { PaymentMethod } from "@/features/money-accounts/payment-methods";
import { api } from "@/lib/api-client";
import { documentApi } from "@/lib/document-api";
import type { AmountText } from "@/lib/formatters";
import { pickParams } from "@/lib/use-list-params";

type Named = { id: string; name: string };
export type OrderStatus = Exclude<DocumentStatus, "POSTED" | "REVERSED">;

export const purchasePaymentStatuses = ["PAID", "PARTIAL", "DUE", "CANCELLED"] as const;
export type PurchasePaymentStatus = (typeof purchasePaymentStatuses)[number];

export type PurchaseListLine = {
  id: string;
  item: Named & { sku: string };
  unit: Named;
  quantity: AmountText;
};

/** Amounts are missing for users who may not see costs. */
export type PurchaseOrder = {
  id: string;
  number: string;
  date: string;
  expectedDate: string | null;
  status: OrderStatus;
  paymentStatus: PurchasePaymentStatus;
  hasBill: boolean;
  supplier: Named & { code: string };
  lines: PurchaseListLine[];
  total?: AmountText;
  paidAmount?: AmountText;
  dueAmount?: AmountText;
};

export type PurchasePaymentRecord = {
  id: string;
  number: string;
  date: string;
  amount: AmountText;
  method: PaymentMethod;
  reference: string | null;
  account: Named;
};

export type OrderLine = {
  id: string;
  item: Named & { sku: string };
  unit: Named;
  quantity: AmountText;
  received: AmountText;
  remaining: AmountText;
  unitCost?: AmountText;
  discount?: AmountText;
  taxRate?: AmountText;
  netAmount?: AmountText;
  taxAmount?: AmountText;
};

export type PurchaseOrderDetail = Omit<PurchaseOrder, "lines"> & {
  note: string | null;
  landedCost?: AmountText;
  netAmount?: AmountText;
  taxAmount?: AmountText;
  lines: OrderLine[];
  receipts: { id: string; number: string; date: string; status: DocumentStatus }[];
  payments?: PurchasePaymentRecord[];
};

export type PurchaseSummary = {
  totalPurchases: number;
  paidCount: number;
  partialCount: number;
  dueCount: number;
  cancelledCount: number;
  purchasesWithDueCount: number;
  totalAmount: AmountText;
  totalPaid: AmountText;
  totalDue: AmountText;
  paidPercent: AmountText | null;
};

export type OrderInput = {
  supplierId: string;
  date: string;
  expectedDate: string | null;
  landedCost: string;
  note: string | null;
  lines: {
    itemId: string;
    unitId: string;
    quantity: string;
    unitCost: string;
    discount: string;
    taxRate: string;
  }[];
};

export type DirectPaymentInput = {
  amount: string;
  method: PaymentMethod;
  accountId: string;
  reference: string | null;
  date?: string;
  note?: string | null;
};

export type DirectPurchaseInput = OrderInput & {
  id: string;
  invoiceNumber: string | null;
  payment?: DirectPaymentInput;
};

export type PayPurchaseInput = DirectPaymentInput & { id: string };

export const purchaseOrdersApi = documentApi<PurchaseOrder, PurchaseOrderDetail, OrderInput>(
  "purchase-orders",
  ["open", "paymentStatus"],
);

export const usePurchaseSummary = (params: URLSearchParams, enabled: boolean) => {
  const query = pickParams(params, [
    "search",
    "status",
    "paymentStatus",
    "open",
    "supplierId",
    "from",
    "to",
  ]);
  return useQuery({
    queryKey: ["purchase-orders", "summary", query],
    queryFn: () => api<PurchaseSummary>(`/purchase-orders/summary?${query}`),
    enabled,
    placeholderData: keepPreviousData,
  });
};

const refreshRelated = (queryClient: ReturnType<typeof useQueryClient>) => {
  for (const key of [
    "purchase-orders",
    "inventory",
    "products",
    "suppliers",
    "goods-receipts",
    "supplier-bills",
    "supplier-payments",
    "money-accounts",
    "accounts",
    "dashboard",
    "reports",
  ]) {
    queryClient.invalidateQueries({ queryKey: [key] });
  }
};

export const useCreateDirectPurchase = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: DirectPurchaseInput) =>
      api<{ id: string; number: string }>("/purchase-orders/direct", { method: "POST", body }),
    onSuccess: () => refreshRelated(queryClient),
  });
};

export const usePayPurchase = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ orderId, ...body }: PayPurchaseInput & { orderId: string }) =>
      api<{ id: string; number: string }>(`/purchase-orders/${orderId}/pay`, {
        method: "POST",
        body,
      }),
    onSuccess: () => refreshRelated(queryClient),
  });
};

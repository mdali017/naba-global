import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { DocumentStatus } from "@/components/shared/document-status-badge";
import type { CreditMode } from "@/features/dealers/api";
import type { PaymentMethod } from "@/features/money-accounts/payment-methods";
import { api } from "@/lib/api-client";
import { documentApi } from "@/lib/document-api";
import type { AmountText } from "@/lib/formatters";
import { pickParams } from "@/lib/use-list-params";

type Named = { id: string; name: string };
export type Dealer = Named & { code: string };

export const orderStatuses = [
  "DRAFT",
  "PENDING",
  "APPROVED",
  "PARTLY_DELIVERED",
  "DELIVERED",
  "CLOSED",
  "CANCELLED",
] as const satisfies DocumentStatus[];
export type OrderStatus = (typeof orderStatuses)[number];

export const orderSimpleStatuses = ["PROCESSING", "COMPLETE", "CANCELLED"] as const;
export type OrderDisplayStatus = (typeof orderSimpleStatuses)[number];

export type OrderListLine = {
  id: string;
  item: Named & { sku: string };
  unit: Named;
  quantity: AmountText;
};

export type Order = {
  id: string;
  number: string;
  date: string;
  deliveryDate: string | null;
  status: OrderStatus;
  displayStatus: OrderDisplayStatus;
  paidAmount: AmountText;
  dueAmount: AmountText;
  dealer: Dealer;
  salesExecutive: Named | null;
  total: AmountText;
  lines: OrderListLine[];
};

export type OrdersSummary = {
  totalOrders: number;
  processingCount: number;
  completeCount: number;
  cancelledCount: number;
  dueOrderCount: number;
  totalAmount: AmountText;
  totalPaid: AmountText;
  totalDue: AmountText;
  collectedPercent: AmountText | null;
};

/** Whether the dealer may have this order. "problems" is empty when it fits. */
export type Credit = {
  mode: CreditMode;
  limit: AmountText;
  days: number;
  outstanding: AmountText;
  unbilled: AmountText;
  orderTotal: AmountText;
  exposure: AmountText;
  overdue: AmountText;
  problems: ("LIMIT" | "OVERDUE" | "TERMS")[];
};

type Amounts = {
  grossAmount: AmountText;
  discountAmount: AmountText;
  netAmount: AmountText;
  taxAmount: AmountText;
};

type LinePrice = Amounts & {
  listPrice: AmountText;
  unitPrice: AmountText;
  manualDiscount: AmountText;
  taxRate: AmountText;
};

export type OrderLine = LinePrice & {
  id: string;
  item: Named & { sku: string };
  unit: Named;
  quantity: AmountText;
  delivered: AmountText;
  remaining: AmountText;
};

type OrderAmounts = Amounts & {
  transportCharge: AmountText;
  total: AmountText;
  pricesIncludeVat: boolean;
  /** More taken off by hand than usual, so it needs someone who may approve that. */
  overDiscounted: boolean;
};

export type OrderDetail = Omit<Order, "lines"> &
  OrderAmounts & {
    deliveryAddress: string | null;
    paymentDays: number;
    note: string | null;
    orderDiscount: AmountText;
    overrideReason: string | null;
    credit: Credit | null;
    lines: OrderLine[];
    deliveries: { id: string; number: string; date: string; status: DocumentStatus }[];
    invoices: { id: string; number: string; date: string; total: AmountText }[];
    payments: {
      id: string;
      number: string;
      date: string;
      amount: AmountText;
      status: DocumentStatus;
      method: PaymentMethod;
    }[];
  };

export type OrderPaymentInput = {
  amount: string;
  method: PaymentMethod;
  accountId: string;
  reference: string | null;
  chequeDate: string | null;
  bankName: string | null;
};

export type OrderInput = {
  dealerId: string;
  salesExecutiveId: string | null;
  date: string;
  deliveryDate: string | null;
  deliveryAddress: string | null;
  /** Empty for the dealer's own. */
  paymentDays: number | null;
  discount: string;
  transportCharge: string;
  note: string | null;
  payment?: OrderPaymentInput;
  lines: {
    itemId: string;
    unitId: string;
    quantity: string;
    /** Empty for the price on the list. */
    unitPrice: string | null;
    discount: string;
  }[];
};

export const ordersApi = documentApi<Order, OrderDetail, OrderInput>("orders", ["open"]);

export const useOrdersSummary = (params: URLSearchParams) => {
  const query = pickParams(params, [
    "search",
    "status",
    "open",
    "dealerId",
    "from",
    "to",
  ]);
  return useQuery({
    queryKey: ["orders", "summary", query],
    queryFn: () => api<OrdersSummary>(`/orders/summary?${query}`),
    placeholderData: keepPreviousData,
  });
};

/** What an order would cost now. The rules are only known to the API. */
export type Quote = OrderAmounts & {
  paymentDays: number;
  discountEnabled: boolean;
  vatEnabled: boolean;
  /** Names of the discounts that were given on the whole order. */
  rules: string[];
  lines: (LinePrice & {
    itemId: string;
    rules: string[];
    /** What is free in stock, in the unit of the line. Missing for users who may not see stock. */
    available: AmountText | null;
  })[];
  credit: Credit;
};

export const useQuote = (input: OrderInput | null) =>
  useQuery({
    queryKey: ["orders", "quote", input],
    queryFn: () => api<Quote>("/orders/quote", { method: "POST", body: input }),
    enabled: input !== null,
    placeholderData: keepPreviousData,
    retry: false,
  });

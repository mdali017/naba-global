import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { DocumentStatus } from "@/components/shared/document-status-badge";
import type { CreditMode } from "@/features/dealers/api";
import { api } from "@/lib/api-client";
import { documentApi } from "@/lib/document-api";
import type { AmountText } from "@/lib/formatters";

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

export type Order = {
  id: string;
  number: string;
  date: string;
  deliveryDate: string | null;
  status: OrderStatus;
  dealer: Dealer;
  salesExecutive: Named | null;
  total: AmountText;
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

export type OrderDetail = Order &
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

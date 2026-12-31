import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { DocumentStatus } from "@/components/shared/document-status-badge";
import type { Dealer, OrderDisplayStatus } from "@/features/orders/api";
import { apiPage } from "@/lib/api-client";
import { documentApi } from "@/lib/document-api";
import type { AmountText } from "@/lib/formatters";
import { pickParams } from "@/lib/use-list-params";

type Reference = { id: string; number: string };

export const invoiceStates = ["open", "overdue", "paid"] as const;
export type InvoiceState = (typeof invoiceStates)[number];

/** The same words as other documents use for their status. */
export const stateBadges = {
  open: "OPEN",
  overdue: "OVERDUE",
  paid: "PAID",
} as const satisfies Record<InvoiceState, DocumentStatus>;

export type Invoice = {
  id: string;
  number: string;
  date: string;
  dueDate: string;
  total: AmountText;
  /** What is still to be paid. */
  open: AmountText;
  state: InvoiceState;
  dealer: Dealer;
  order: Reference;
  delivery: Reference;
};

export type InvoiceLine = {
  id: string;
  sku: string;
  name: string;
  unitName: string;
  quantity: AmountText;
  returned: AmountText;
  returnable: AmountText;
  unitPrice: AmountText;
  discountAmount: AmountText;
  netAmount: AmountText;
  taxRate: AmountText;
  taxAmount: AmountText;
  /** Missing for users who may not see costs. */
  costAmount?: AmountText;
};

export type InvoiceDetail = Invoice & {
  dealerName: string;
  dealerAddress: string | null;
  dealerBin: string | null;
  deliveryAddress: string | null;
  pricesIncludeVat: boolean;
  grossAmount: AmountText;
  discountAmount: AmountText;
  netAmount: AmountText;
  taxAmount: AmountText;
  transportCharge: AmountText;
  paid: AmountText;
  credited: AmountText;
  costAmount?: AmountText;
  /** Whether the VAT form can be printed. */
  hasMushak: boolean;
  lines: InvoiceLine[];
  settlements: {
    id: string;
    source: "OPENING" | "PAYMENT" | "CREDIT_NOTE" | "COMMISSION";
    sourceId: string;
    number: string | null;
    amount: AmountText;
    date: string;
  }[];
  returns: (Reference & { date: string; status: DocumentStatus; total: AmountText })[];
};

/** Invoices are made by deliveries, so there is nothing to create or change here. */
export const invoicesApi = documentApi<Invoice, InvoiceDetail, never>("invoices", ["state"]);

export const invoiceKinds = ["ORDER", "PAYMENT", "TAX"] as const;
export type InvoiceKind = (typeof invoiceKinds)[number];

export type UnifiedInvoice = {
  id: string;
  kind: InvoiceKind;
  docId: string;
  number: string;
  date: string;
  createdAt: string;
  dealer: Dealer;
  total: AmountText;
  status: OrderDisplayStatus | InvoiceState | DocumentStatus;
  pdfPath: string;
  openHref: string;
  reference: string | null;
};

const unifiedParams = ["search", "kind", "dealerId", "from", "to", "sort", "order", "page"];

export function useAllInvoices(params: URLSearchParams) {
  const query = pickParams(params, unifiedParams);
  return useQuery({
    queryKey: ["invoices", "all", query],
    queryFn: () => apiPage<UnifiedInvoice>(`/invoices/all?${query}`),
    placeholderData: keepPreviousData,
  });
}

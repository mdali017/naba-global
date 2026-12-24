import type { DocumentStatus } from "@/components/shared/document-status-badge";
import type { PaymentMethod } from "@/features/money-accounts/payment-methods";
import { documentApi } from "@/lib/document-api";
import type { AmountText } from "@/lib/formatters";

export type SupplierPayment = {
  id: string;
  number: string;
  date: string;
  amount: AmountText;
  /** The part that pays no bill yet. */
  advance: AmountText;
  method: PaymentMethod;
  reference: string | null;
  status: DocumentStatus;
  supplier: { id: string; code: string; name: string };
  account: { id: string; name: string };
};

export type SupplierPaymentDetail = SupplierPayment & {
  note: string | null;
  allocations: {
    id: string;
    amount: AmountText;
    bill: { id: string; number: string; invoiceNumber: string } | null;
  }[];
};

export type PaymentInput = {
  supplierId: string;
  date: string;
  amount: string;
  method: PaymentMethod;
  accountId: string;
  reference: string | null;
  note: string | null;
};

export const supplierPaymentsApi = documentApi<SupplierPayment, SupplierPaymentDetail, PaymentInput>(
  "supplier-payments",
  ["method"],
);

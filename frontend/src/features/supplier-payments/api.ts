import type { DocumentStatus } from "@/components/shared/document-status-badge";
import type { MoneyKind } from "@/features/money-accounts/api";
import { documentApi } from "@/lib/document-api";
import type { AmountText } from "@/lib/formatters";

/** The kind of account that goes with each way to pay. */
export const paymentMethods = {
  CASH: "CASH",
  BANK: "BANK",
  CHEQUE: "BANK",
  MOBILE: "MOBILE",
} as const satisfies Record<string, MoneyKind>;
export type PaymentMethod = keyof typeof paymentMethods;
export const paymentMethodNames = Object.keys(paymentMethods) as PaymentMethod[];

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

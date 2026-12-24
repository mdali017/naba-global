import type { DocumentStatus } from "@/components/shared/document-status-badge";
import type { PaymentMethod } from "@/features/money-accounts/payment-methods";
import type { Dealer } from "@/features/orders/api";
import { documentApi } from "@/lib/document-api";
import type { AmountText } from "@/lib/formatters";

/** Money given back to a dealer from their advance. */
export type Refund = {
  id: string;
  number: string;
  date: string;
  amount: AmountText;
  method: PaymentMethod;
  reference: string | null;
  reason: string;
  status: DocumentStatus;
  dealer: Dealer;
  account: { id: string; name: string };
};

export type RefundInput = {
  dealerId: string;
  date: string;
  amount: string;
  method: PaymentMethod;
  accountId: string;
  reference: string | null;
  reason: string;
};

export const refundsApi = documentApi<Refund, Refund, RefundInput>("refunds");

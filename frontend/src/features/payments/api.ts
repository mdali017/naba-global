import type { DocumentStatus } from "@/components/shared/document-status-badge";
import type { PaymentMethod } from "@/features/money-accounts/payment-methods";
import type { Dealer } from "@/features/orders/api";
import { documentApi } from "@/lib/document-api";
import type { AmountText } from "@/lib/formatters";

type Named = { id: string; name: string };

export const paymentStatuses = [
  "CLAIMED",
  "PENDING_CLEARANCE",
  "POSTED",
  "BOUNCED",
  "REVERSED",
  "REJECTED",
] as const satisfies DocumentStatus[];

/** Money from a dealer. It counts once its status is POSTED. */
export type Payment = {
  id: string;
  number: string;
  date: string;
  amount: AmountText;
  method: PaymentMethod;
  reference: string | null;
  chequeDate: string | null;
  status: (typeof paymentStatuses)[number];
  dealer: Dealer;
  account: Named;
  collector: Named | null;
};

export type PaymentDetail = Payment & {
  bankName: string | null;
  note: string | null;
  postedOn: string | null;
  /** The part that settles nothing yet. */
  advance: AmountText;
  allocations: {
    id: string;
    target: "OPENING" | "INVOICE" | "REFUND" | "COMMISSION";
    targetId: string;
    number: string | null;
    amount: AmountText;
    date: string;
  }[];
};

export type PaymentInput = {
  dealerId: string;
  date: string;
  amount: string;
  method: PaymentMethod;
  accountId: string;
  reference: string | null;
  chequeDate: string | null;
  bankName: string | null;
  collectorId: string | null;
  note: string | null;
};

export const paymentsApi = documentApi<Payment, PaymentDetail, PaymentInput>("payments", ["method"]);

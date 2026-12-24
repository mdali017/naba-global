import type { DocumentStatus } from "@/components/shared/document-status-badge";
import type { Dealer } from "@/features/orders/api";
import { documentApi } from "@/lib/document-api";
import type { AmountText } from "@/lib/formatters";

export type SalesReturn = {
  id: string;
  number: string;
  date: string;
  status: DocumentStatus;
  reason: string;
  /** Zero until it is approved. */
  total: AmountText;
  dealer: Dealer;
  invoice: { id: string; number: string };
};

export type SalesReturnDetail = SalesReturn & {
  netAmount: AmountText;
  taxAmount: AmountText;
  /** The part that no invoice needed. */
  advance: AmountText;
  lines: {
    id: string;
    invoiceLineId: string;
    item: { id: string; sku: string; name: string };
    unitName: string;
    sold: AmountText;
    good: AmountText;
    damaged: AmountText;
  }[];
};

export type SalesReturnInput = {
  invoiceId: string;
  date: string;
  reason: string;
  lines: { invoiceLineId: string; good: string; damaged: string }[];
};

export const salesReturnsApi = documentApi<SalesReturn, SalesReturnDetail, SalesReturnInput>(
  "sales-returns",
);

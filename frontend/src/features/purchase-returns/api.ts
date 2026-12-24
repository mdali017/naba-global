import type { DocumentStatus } from "@/components/shared/document-status-badge";
import { documentApi } from "@/lib/document-api";
import type { AmountText } from "@/lib/formatters";

type Named = { id: string; name: string };

export type PurchaseReturn = {
  id: string;
  number: string;
  date: string;
  reason: string;
  status: DocumentStatus;
  receipt: { id: string; number: string };
  supplier: Named;
  /** Missing for users who may not see costs. */
  total?: AmountText;
};

export type ReturnLine = {
  id: string;
  receiptLineId: string;
  item: Named & { sku: string };
  unit: { name: string };
  accepted: AmountText;
  quantity: AmountText;
};

export type PurchaseReturnDetail = PurchaseReturn & { lines: ReturnLine[] };

export type ReturnInput = {
  date: string;
  reason: string;
  lines: { receiptLineId: string; quantity: string }[];
};

export const purchaseReturnsApi = documentApi<
  PurchaseReturn,
  PurchaseReturnDetail,
  ReturnInput & { receiptId?: string }
>("purchase-returns");

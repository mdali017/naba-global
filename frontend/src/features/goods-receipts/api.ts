import type { DocumentStatus } from "@/components/shared/document-status-badge";
import { documentApi } from "@/lib/document-api";
import type { AmountText } from "@/lib/formatters";

type Named = { id: string; name: string };
type Numbered = { id: string; number: string };

/** Amounts are missing for users who may not see costs. */
export type GoodsReceipt = Numbered & {
  date: string;
  status: DocumentStatus;
  challanNumber: string | null;
  order: Numbered & { supplier: Named };
  bill: (Numbered & { status: DocumentStatus }) | null;
  value?: AmountText;
  /** What a bill for it should be about: its value less what went back. */
  openValue?: AmountText;
};

export type ReceiptLine = {
  id: string;
  orderLineId: string;
  item: Named & { sku: string };
  unit: { name: string };
  ordered: AmountText;
  accepted: AmountText;
  damaged: AmountText;
  rejected: AmountText;
  returned: AmountText;
  value?: AmountText;
};

export type GoodsReceiptDetail = GoodsReceipt & {
  note: string | null;
  lines: ReceiptLine[];
  returns: (Numbered & { date: string; status: DocumentStatus })[];
};

export type ReceiptInput = {
  date: string;
  challanNumber: string | null;
  note: string | null;
  lines: { orderLineId: string; accepted: string; damaged: string; rejected: string }[];
};

export const goodsReceiptsApi = documentApi<
  GoodsReceipt,
  GoodsReceiptDetail,
  ReceiptInput & { orderId?: string }
>("goods-receipts", ["unbilled"]);

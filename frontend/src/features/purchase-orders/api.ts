import type { DocumentStatus } from "@/components/shared/document-status-badge";
import { documentApi } from "@/lib/document-api";
import type { AmountText } from "@/lib/formatters";

type Named = { id: string; name: string };
export type OrderStatus = Exclude<DocumentStatus, "POSTED" | "REVERSED">;

/** Amounts are missing for users who may not see costs. */
export type PurchaseOrder = {
  id: string;
  number: string;
  date: string;
  expectedDate: string | null;
  status: OrderStatus;
  supplier: Named & { code: string };
  total?: AmountText;
};

export type OrderLine = {
  id: string;
  item: Named & { sku: string };
  unit: Named;
  quantity: AmountText;
  received: AmountText;
  remaining: AmountText;
  unitCost?: AmountText;
  discount?: AmountText;
  taxRate?: AmountText;
  netAmount?: AmountText;
  taxAmount?: AmountText;
};

export type PurchaseOrderDetail = PurchaseOrder & {
  note: string | null;
  landedCost?: AmountText;
  netAmount?: AmountText;
  taxAmount?: AmountText;
  lines: OrderLine[];
  receipts: { id: string; number: string; date: string; status: DocumentStatus }[];
};

export type OrderInput = {
  supplierId: string;
  date: string;
  expectedDate: string | null;
  landedCost: string;
  note: string | null;
  lines: {
    itemId: string;
    unitId: string;
    quantity: string;
    unitCost: string;
    discount: string;
    taxRate: string;
  }[];
};

export const purchaseOrdersApi = documentApi<PurchaseOrder, PurchaseOrderDetail, OrderInput>(
  "purchase-orders",
  ["open"],
);

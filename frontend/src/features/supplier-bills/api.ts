import { useQuery } from "@tanstack/react-query";
import type { DocumentStatus } from "@/components/shared/document-status-badge";
import type { PaymentMethod } from "@/features/money-accounts/payment-methods";
import { api, apiPage } from "@/lib/api-client";
import { documentApi } from "@/lib/document-api";
import type { AmountText } from "@/lib/formatters";
import type { GoodsReceipt } from "@/features/goods-receipts/api";

export type SupplierBill = {
  id: string;
  number: string;
  /** Number on the supplier's own invoice. */
  invoiceNumber: string;
  date: string;
  dueDate: string;
  status: DocumentStatus;
  supplier: { id: string; code: string; name: string };
  netAmount: AmountText;
  taxAmount: AmountText;
  total: AmountText;
  paid: AmountText;
  returned: AmountText;
  open: AmountText;
  overdue: boolean;
};

export type SupplierBillDetail = SupplierBill & {
  note: string | null;
  /** What the goods on it are worth, less what went back before the bill. */
  receiptsValue: AmountText;
  receipts: {
    id: string;
    number: string;
    date: string;
    challanNumber: string | null;
    order: { id: string; number: string };
    value: AmountText;
    /** The value less what went back before the bill. */
    openValue: AmountText;
  }[];
  payments: {
    key: string;
    id: string;
    number: string;
    date: string;
    method: PaymentMethod;
    amount: AmountText;
  }[];
};

export type BillInput = {
  supplierId: string;
  receiptIds: string[];
  invoiceNumber: string;
  date: string;
  dueDate: string;
  netAmount: string;
  taxAmount: string;
  note: string | null;
};

export const supplierBillsApi = documentApi<SupplierBill, SupplierBillDetail, BillInput>(
  "supplier-bills",
  ["overdue"],
);

/** Posted receipts of a supplier that are not on a bill yet. */
export const useUnbilledReceipts = (supplierId: string) =>
  useQuery({
    queryKey: ["goods-receipts", "unbilled", supplierId],
    queryFn: () =>
      apiPage<GoodsReceipt>(
        `/goods-receipts?unbilled=true&supplierId=${supplierId}&pageSize=100&order=asc`,
      ),
    enabled: supplierId !== "",
  });

export type OpenItem = {
  /** Empty for the opening balance. */
  billId: string | null;
  number: string | null;
  invoiceNumber: string | null;
  date: string;
  dueDate: string | null;
  total: AmountText;
  open: AmountText;
};

/** Everything we still owe a supplier, the oldest first. */
export const useOpenItems = (supplierId: string) =>
  useQuery({
    queryKey: ["supplier-bills", "open", supplierId],
    queryFn: () => api<OpenItem[]>(`/supplier-bills/open/${supplierId}`),
    enabled: supplierId !== "",
  });

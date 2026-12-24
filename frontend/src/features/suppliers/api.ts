import type { AmountText } from "@/lib/formatters";
import { recordApi } from "@/lib/record-api";

export type Supplier = {
  id: string;
  code: string;
  name: string;
  contactPerson: string | null;
  mobile: string | null;
  email: string | null;
  address: string | null;
  bin: string | null;
  paymentDays: number;
  bankDetails: string | null;
  isActive: boolean;
  /** Positive: we owe the supplier. Negative: they hold our advance. */
  balance: AmountText;
};
export type SupplierDetail = Supplier & { opening: { amount: AmountText; date: string } | null };

export type SupplierInput = Omit<Supplier, "id" | "code" | "balance"> & {
  code: string | null;
  openingBalance?: string;
  openingDate?: string;
};

export const suppliersApi = recordApi<Supplier, SupplierDetail, SupplierInput>("suppliers");

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import type { AmountText } from "@/lib/formatters";
import { recordApi } from "@/lib/record-api";

export const itemTypes = ["RAW_MATERIAL", "PACKAGING", "FINISHED_GOOD", "TRADING_GOOD"] as const;
export type ItemType = (typeof itemTypes)[number];

type Named = { id: string; name: string };

export type Product = {
  id: string;
  sku: string;
  name: string;
  type: ItemType;
  category: Named | null;
  brand: Named | null;
  size: Named | null;
  shade: Named | null;
  unit: Named;
  /** Missing for users who may not see costs. */
  defaultCost?: AmountText;
  dealerPrice: AmountText;
  mrp: AmountText;
  minStock: AmountText;
  taxCode: string | null;
  imageId: string | null;
  isActive: boolean;
  stock: { quantity: AmountText; reserved: AmountText; available: AmountText };
};

export type ProductDetail = Product & {
  units: { unitId: string; unit: Named; factor: AmountText }[];
  listPrices: { listId: string; list: Named; price: AmountText }[];
};

export type ProductInput = {
  sku: string;
  name: string;
  type: string;
  categoryId: string | null;
  brandId: string | null;
  sizeId: string | null;
  shadeId: string | null;
  unitId: string;
  defaultCost?: string;
  dealerPrice: string;
  mrp: string;
  minStock: string;
  taxCode: string | null;
  isActive: boolean;
  units: { unitId: string; factor: string }[];
  listPrices: { listId: string; price: string }[];
};

export type PriceChange = {
  id: string;
  kind: "COST" | "DEALER" | "MRP";
  price: AmountText;
  createdAt: string;
  changedBy: string;
};

export const productsApi = recordApi<Product, ProductDetail, ProductInput>("products", [
  "type",
  "categoryId",
  "brandId",
]);

export const usePriceHistory = (id: string) =>
  useQuery({
    queryKey: ["products", "prices", id],
    queryFn: () => api<PriceChange[]>(`/products/${id}/prices`),
  });

/** A file replaces the picture, null removes it. */
export const useSaveImage = (id: string) =>
  productsApi.useChange((file: File | null) =>
    file
      ? api(`/products/${id}/image`, { method: "PUT", body: file })
      : api(`/products/${id}/image`, { method: "DELETE" }),
  );

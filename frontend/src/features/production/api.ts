import type { DocumentStatus } from "@/components/shared/document-status-badge";
import type { ItemType } from "@/features/products/api";
import { documentApi } from "@/lib/document-api";
import type { AmountText } from "@/lib/formatters";

type Named = { id: string; name: string };

/** Costs are missing for users who may not see them. */
export type Production = {
  id: string;
  number: string;
  date: string;
  operator: string | null;
  goodQuantity: AmountText;
  status: DocumentStatus;
  outputItem: Named & { sku: string; unit: { name: string } };
  totalCost?: AmountText;
  unitCost?: AmountText;
};

export const costNames = ["laborCost", "overheadCost", "scrapValue", "abnormalLoss"] as const;
export type CostName = (typeof costNames)[number];

export type ProductionLine = {
  id: string;
  item: Named & { sku: string; type: ItemType; unit: { name: string } };
  unit: Named;
  quantity: AmountText;
  wasted: AmountText;
  /** Only until it is posted, in the stock unit of the item. */
  available?: AmountText;
  isShort?: boolean;
  /** What it cost, or would cost at today's average. */
  value?: AmountText;
};

export type ProductionDetail = Production & {
  note: string | null;
  plannedQuantity: AmountText;
  damagedQuantity: AmountText;
  costs?: Record<CostName, AmountText>;
  lines: ProductionLine[];
};

export type ProductionInput = {
  date: string;
  operator: string | null;
  outputItemId: string;
  plannedQuantity: string;
  goodQuantity: string;
  damagedQuantity: string;
  note: string | null;
  costs?: Record<CostName, string>;
  lines: { itemId: string; unitId: string; quantity: string; wasted: string }[];
};

export const productionApi = documentApi<Production, ProductionDetail, ProductionInput>("production");

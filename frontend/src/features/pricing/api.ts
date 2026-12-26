import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import type { AmountText } from "@/lib/formatters";
import type { SuccessText } from "@/lib/success";

type Named = { id: string; name: string };

export type SalesSettings = {
  vatEnabled: boolean;
  pricesIncludeVat: boolean;
  discountEnabled: boolean;
  /** Percent. */
  maxDiscount: string;
  commissionEnabled: boolean;
  blockOverdue: boolean;
};

export type TaxRateInput = {
  code: string;
  name: string;
  hsCode: string | null;
  rate: string;
  effectiveFrom: string;
};
export type TaxRate = TaxRateInput & { id: string; rate: AmountText };

export const valueKinds = ["PERCENT", "AMOUNT"] as const;
export type ValueKind = (typeof valueKinds)[number];

type RuleBasics = {
  name: string;
  kind: ValueKind;
  value: string;
  minAmount: string;
  startsOn: string;
  endsOn: string | null;
  isActive: boolean;
};

export const discountTargets = ["LINE", "ORDER"] as const;
export type DiscountRuleInput = RuleBasics & {
  target: (typeof discountTargets)[number];
  itemId: string | null;
  categoryId: string | null;
  dealerId: string | null;
  maxAmount: string | null;
  priority: number;
  stackable: boolean;
};
export type DiscountRule = Omit<DiscountRuleInput, "itemId" | "categoryId" | "dealerId"> & {
  id: string;
  value: AmountText;
  minAmount: AmountText;
  maxAmount: AmountText | null;
  item: (Named & { sku: string }) | null;
  category: Named | null;
  dealer: Named | null;
};

export const commissionPeriods = ["INVOICE", "MONTH", "YEAR"] as const;
export const commissionBases = ["NET_SALES", "COLLECTED"] as const;
export type CommissionRuleInput = RuleBasics & {
  dealerId: string | null;
  period: (typeof commissionPeriods)[number];
  basis: (typeof commissionBases)[number];
};
export type CommissionRule = Omit<CommissionRuleInput, "dealerId"> & {
  id: string;
  value: AmountText;
  minAmount: AmountText;
  dealer: Named | null;
};

const useList = <Row,>(name: string) =>
  useQuery({ queryKey: ["pricing", name], queryFn: () => api<Row>(`/pricing/${name}`) });

/** Prices of orders depend on all of this, so everything is fetched again after a change. */
function useChange<Value>(
  change: (value: Value) => Promise<unknown>,
  success: SuccessText = "saved",
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: change,
    meta: { success },
    onSuccess: () => void client.invalidateQueries(),
  });
}

function useSave<Input>(name: string, id?: string) {
  return useChange(
    (body: Input) =>
      api(`/pricing/${name}${id ? `/${id}` : ""}`, { method: id ? "PATCH" : "POST", body }),
    id ? "saved" : "added",
  );
}

export const useSalesSettings = () => useList<SalesSettings>("settings");
export const useSaveSalesSettings = () =>
  useChange((body: SalesSettings) => api("/pricing/settings", { method: "PATCH", body }));

export const useTaxRates = () => useList<TaxRate[]>("tax-rates");
export const useAddTaxRate = () => useSave<TaxRateInput>("tax-rates");
export const useRemoveTaxRate = () =>
  useChange((id: string) => api(`/pricing/tax-rates/${id}`, { method: "DELETE" }), "deleted");

export const useDiscountRules = () => useList<DiscountRule[]>("discount-rules");
export const useSaveDiscountRule = (id?: string) => useSave<DiscountRuleInput>("discount-rules", id);

export const useCommissionRules = () => useList<CommissionRule[]>("commission-rules");
export const useSaveCommissionRule = (id?: string) =>
  useSave<CommissionRuleInput>("commission-rules", id);

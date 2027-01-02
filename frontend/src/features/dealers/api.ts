import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import type { AmountText } from "@/lib/formatters";
import { recordApi } from "@/lib/record-api";
import { pickParams } from "@/lib/use-list-params";

export const creditModes = ["LIMITED", "CASH_ONLY", "UNLIMITED"] as const;
export type CreditMode = (typeof creditModes)[number];

type Named = { id: string; name: string };

export type Dealer = {
  id: string;
  code: string;
  name: string;
  contactPerson: string | null;
  mobile: string | null;
  email: string | null;
  billingAddress: string | null;
  deliveryAddress: string | null;
  division: string | null;
  district: string | null;
  area: string | null;
  territory: Named | null;
  bin: string | null;
  tin: string | null;
  salesExecutive: Named | null;
  priceList: Named | null;
  creditMode: CreditMode;
  creditLimit: AmountText;
  creditDays: number;
  isActive: boolean;
  /** Positive: the dealer owes us. Negative: we hold their advance. */
  balance: AmountText;
  orderCount: number;
  totalAmount: AmountText;
  paidAmount: AmountText;
  dueAmount: AmountText;
};

export type DealersSummary = {
  totalDealers: number;
  activeCount: number;
  inactiveCount: number;
  dealersWithDueCount: number;
  totalOrders: number;
  totalAmount: AmountText;
  totalPaid: AmountText;
  totalDue: AmountText;
  collectedPercent: AmountText | null;
};

export type Opening = { amount: AmountText; date: string };
export type DealerDetail = Dealer & { opening: Opening | null };

export type DealerInput = {
  code: string | null;
  name: string;
  contactPerson: string | null;
  mobile: string | null;
  email: string | null;
  billingAddress: string | null;
  deliveryAddress: string | null;
  division: string | null;
  district: string | null;
  area: string | null;
  territoryId: string | null;
  bin: string | null;
  tin: string | null;
  salesExecutiveId: string | null;
  priceListId: string | null;
  creditMode: string;
  creditLimit: string;
  creditDays: number;
  isActive: boolean;
  openingBalance?: string;
  openingDate?: string;
};

export const dealersApi = recordApi<Dealer, DealerDetail, DealerInput>("dealers", [
  "division",
  "district",
  "territoryId",
  "salesExecutiveId",
]);

export const useDealersSummary = (params: URLSearchParams) => {
  const query = pickParams(params, [
    "search",
    "status",
    "division",
    "district",
    "territoryId",
    "salesExecutiveId",
  ]);
  return useQuery({
    queryKey: ["dealers", "summary", query],
    queryFn: () => api<DealersSummary>(`/dealers/summary?${query}`),
    placeholderData: keepPreviousData,
  });
};

type Place = { code: string; en: string; bn: string };
export type Division = Place & { districts: Place[] };

/** Divisions and districts of Bangladesh, in both languages. */
export const usePlaces = () =>
  useQuery({
    queryKey: ["places"],
    queryFn: () => api<Division[]>("/dealers/places"),
    staleTime: Infinity,
  });

export const useExecutives = () =>
  useQuery({ queryKey: ["executives"], queryFn: () => api<Named[]>("/dealers/executives") });

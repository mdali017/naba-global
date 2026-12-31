import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api-client";

export const moneyKinds = ["CASH", "BANK", "MOBILE"] as const;
export type MoneyKind = (typeof moneyKinds)[number];

export type MoneyAccountInput = { name: string; kind: MoneyKind; isActive: boolean };
export type MoneyAccount = MoneyAccountInput & { id: string; code: string; isBuiltIn: boolean };

/** Cash boxes, bank accounts and mobile wallets. */
export const useMoneyAccounts = (enabled = true) =>
  useQuery({
    queryKey: ["money-accounts"],
    queryFn: () => api<MoneyAccount[]>("/money-accounts"),
    enabled,
  });

export function useSaveMoneyAccount(id?: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: MoneyAccountInput) =>
      id
        ? api(`/money-accounts/${id}`, { method: "PATCH", body })
        : api("/money-accounts", { method: "POST", body }),
    meta: { success: id ? "saved" : "added" },
    onSuccess: () => void client.invalidateQueries({ queryKey: ["money-accounts"] }),
  });
}

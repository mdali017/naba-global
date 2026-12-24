import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { DocumentStatus } from "@/components/shared/document-status-badge";
import type { Dealer } from "@/features/orders/api";
import type { CommissionRule } from "@/features/pricing/api";
import { api } from "@/lib/api-client";
import { documentApi } from "@/lib/document-api";
import type { AmountText } from "@/lib/formatters";

export const commissionStatuses = [
  "ACCRUED",
  "REVIEWED",
  "APPROVED",
  "CREDITED",
  "PAID",
  "REVERSED",
] as const satisfies DocumentStatus[];

/** Negative when goods came back after the commission was worked out. */
export type Commission = {
  id: string;
  number: string;
  /** Number of the invoice. Empty for a month or year. */
  sourceLabel: string | null;
  periodFrom: string;
  periodTo: string;
  basisAmount: AmountText;
  amount: AmountText;
  status: (typeof commissionStatuses)[number];
  settledOn: string | null;
  dealer: Dealer;
  rule: Pick<CommissionRule, "id" | "name" | "period" | "basis" | "kind" | "value">;
  account: { id: string; name: string } | null;
};

export const commissionsApi = documentApi<Commission, Commission, never>("commissions");

export function useWorkOut() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () =>
      api<{ count: number; amount: AmountText }>("/commissions/work-out", {
        method: "POST",
        body: {},
      }),
    onSuccess: () => void client.invalidateQueries(),
  });
}

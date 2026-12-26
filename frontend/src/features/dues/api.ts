import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import type { CreditMode } from "@/features/dealers/api";
import { api, apiPage, type Page } from "@/lib/api-client";
import type { AmountText } from "@/lib/formatters";
import type { SuccessText } from "@/lib/success";
import { useFormatters } from "@/lib/use-formatters";
import { pickParams } from "@/lib/use-list-params";

type Named = { id: string; name: string };

/** How long amounts are past their due date. */
export const ages = ["current", "days30", "days60", "days90", "older"] as const;
type Ages = Record<(typeof ages)[number], AmountText>;

export type DealerDue = Named &
  Ages & {
    code: string;
    mobile: string | null;
    salesExecutive: Named | null;
    due: AmountText;
    overdue: AmountText;
    advance: AmountText;
    pendingCheques: AmountText;
    nextFollowUp: string | null;
  };

export type DuesPage = Page<DealerDue> & {
  totals: Ages & Record<"due" | "overdue" | "advance" | "pendingCheques", AmountText>;
  followUpsDue: number;
};

const names = ["search", "state", "salesExecutiveId", "sort", "order"];

export const useDues = (params: URLSearchParams) => {
  const query = pickParams(params, [...names, "page"]);
  return useQuery({
    queryKey: ["dues", "list", query],
    queryFn: () => apiPage<DealerDue>(`/receivables?${query}`) as Promise<DuesPage>,
    placeholderData: keepPreviousData,
  });
};

export function useDuesExportPath(params: URLSearchParams) {
  const query = new URLSearchParams(pickParams(params, names));
  query.set("language", useLocale());
  return `/receivables/export?${query}`;
}

export type Debt = {
  target: "OPENING" | "INVOICE" | "COMMISSION";
  targetId: string;
  number: string | null;
  date: string;
  dueDate: string;
  total: AmountText;
  open: AmountText;
  isOverdue: boolean;
};

export type DealerCredit = {
  source: "OPENING" | "PAYMENT" | "CREDIT_NOTE" | "COMMISSION";
  sourceId: string;
  number: string | null;
  date: string;
  total: AmountText;
  open: AmountText;
};

export type FollowUp = {
  id: string;
  note: string;
  nextDate: string | null;
  createdAt: string;
  doneAt: string | null;
  assignee: Named | null;
};

export type Receivable = {
  dealer: Named & {
    code: string;
    mobile: string | null;
    creditMode: CreditMode;
    creditLimit: AmountText;
    creditDays: number;
  };
  due: AmountText;
  overdue: AmountText;
  advance: AmountText;
  balance: AmountText;
  pendingCheques: AmountText;
  debts: Debt[];
  credits: DealerCredit[];
  /** Payments that do not count yet. */
  waiting: {
    id: string;
    number: string;
    date: string;
    amount: AmountText;
    status: "CLAIMED" | "PENDING_CLEARANCE";
  }[];
  followUps: FollowUp[];
};

/** Everything about one dealer's money. */
export const useReceivable = (dealerId: string) =>
  useQuery({
    queryKey: ["dues", "one", dealerId],
    queryFn: () => api<Receivable>(`/receivables/${dealerId}`),
    enabled: dealerId !== "",
  });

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

export const useSettle = (dealerId: string) =>
  useChange(() => api(`/receivables/${dealerId}/settle`, { method: "POST", body: {} }));

export type FollowUpInput = { note: string; nextDate: string | null; assignedTo: string | null };

export const useAddFollowUp = (dealerId: string) =>
  useChange((body: FollowUpInput) =>
    api(`/receivables/${dealerId}/follow-ups`, { method: "POST", body }),
  );

export const useFinishFollowUp = () =>
  useChange((id: string) => api(`/receivables/follow-ups/${id}/done`, { method: "POST", body: {} }));

/** Name and due date of something a dealer still has to pay. */
export function useDebtText() {
  const t = useTranslations("Invoices");
  const targetT = useTranslations("DebtTargets");
  const format = useFormatters();
  return ({ target, number, dueDate, open }: Debt) => ({
    title: number ?? targetT(target),
    note: `${t("dueDate")}: ${format.date(dueDate)}, ${t("open")}: ${format.money(open)}`,
  });
}

export type StatementRow = {
  id: string;
  date: string;
  type: string;
  sourceId: string;
  number: string | null;
  note: string | null;
  isReversal: boolean;
  debit: AmountText;
  credit: AmountText;
  balance: AmountText;
};

export type Statement = {
  dealer: Named & { code: string };
  opening: AmountText;
  debit: AmountText;
  credit: AmountText;
  closing: AmountText;
  rows: StatementRow[];
};

export const useStatement = (dealerId: string, range: string) =>
  useQuery({
    queryKey: ["dues", "statement", dealerId, range],
    queryFn: () => api<Statement>(`/receivables/${dealerId}/statement?${range}`),
    placeholderData: keepPreviousData,
  });

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import type { DocumentStatus } from "@/components/shared/document-status-badge";
import type { MoneyKind } from "@/features/money-accounts/api";
import { api, apiPage } from "@/lib/api-client";
import { documentApi } from "@/lib/document-api";
import type { AmountText } from "@/lib/formatters";
import type { SuccessText } from "@/lib/success";
import { pickParams } from "@/lib/use-list-params";
import type en from "@/messages/en.json";

export const entryTypes = [
  "EXPENSE",
  "INCOME",
  "TRANSFER",
  "CAPITAL",
  "DRAWING",
  "LOAN",
  "REPAYMENT",
  "ASSET",
  "OPENING",
  "JOURNAL",
] as const;
export type EntryType = (typeof entryTypes)[number];

export type AccountGroup =
  | "money"
  | "expense"
  | "income"
  | "loan"
  | "asset"
  | "capital"
  | "drawing"
  | "opening"
  | "free"
  | "control";

/** Which accounts are on the other side of the cash box or bank, as in the API. */
export const otherGroups: Record<Exclude<EntryType, "JOURNAL">, AccountGroup[]> = {
  EXPENSE: ["expense"],
  INCOME: ["income"],
  TRANSFER: ["money"],
  CAPITAL: ["capital"],
  DRAWING: ["drawing", "capital"],
  LOAN: ["loan"],
  REPAYMENT: ["loan"],
  ASSET: ["asset"],
  OPENING: ["opening"],
};
/** Types where our money grows, so the cash box or bank is on the debit side. */
export const moneyComesIn: EntryType[] = ["INCOME", "CAPITAL", "LOAN", "OPENING"];
/** Accounts may post these. The others need someone who may approve. */
export const everydayTypes: EntryType[] = ["EXPENSE", "INCOME", "TRANSFER"];

type NamedAccount = { name: string; systemKey: string | null };

/** Built-in accounts have a name in both languages, the company's own keep theirs. */
export function useAccountName() {
  const t = useTranslations("AccountNames");
  return ({ name, systemKey }: NamedAccount) => {
    const key = systemKey as keyof typeof en.AccountNames;
    return systemKey && t.has(key) ? t(key) : name;
  };
}

export type Entry = {
  id: string;
  number: string;
  type: EntryType;
  date: string;
  title: string;
  amount: AmountText;
  reference: string | null;
  status: DocumentStatus;
  lines: {
    id: string;
    debit: AmountText;
    credit: AmountText;
    account: NamedAccount & { id: string; code: string; moneyKind: MoneyKind | null };
  }[];
};
export type EntryDetail = Entry & { note: string | null };

type EntryHead = { date: string; title: string; reference: string | null; note: string | null };
export type EntryInput = EntryHead &
  (
    | {
        type: Exclude<EntryType, "JOURNAL">;
        amount: string;
        accountId: string;
        otherAccountId: string | null;
      }
    | { type: "JOURNAL"; lines: { accountId: string; debit: string; credit: string }[] }
  );

export const entriesApi = documentApi<Entry, EntryDetail, EntryInput>("accounts/entries", [
  "type",
  "accountId",
]);

export type Account = NamedAccount & {
  id: string;
  code: string;
  type: "ASSET" | "LIABILITY" | "EQUITY" | "INCOME" | "EXPENSE";
  group: AccountGroup;
  isActive: boolean;
  balance: AmountText;
};

export const useChart = () =>
  useQuery({
    queryKey: ["accounts", "chart"],
    queryFn: () => api<Account[]>("/accounts/chart"),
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

export const ownGroups = ["expense", "income", "loan", "asset", "capital"] as const;
export type AccountInput = { name: string; group: (typeof ownGroups)[number]; isActive: boolean };
export const useSaveAccount = (id?: string) =>
  useChange(
    (body: AccountInput) =>
      api(`/accounts/chart${id ? `/${id}` : ""}`, { method: id ? "PATCH" : "POST", body }),
    id ? "saved" : "added",
  );

export type BookRow = {
  id: string;
  date: string;
  sourceType: string;
  sourceId: string;
  number: string;
  sourceNumber: string | null;
  note: string | null;
  isReversal: boolean;
  debit: AmountText;
  credit: AmountText;
  balance: AmountText;
  matched: boolean;
};
export type Book = {
  account: { id: string; name: string; kind: MoneyKind };
  opening: AmountText;
  moneyIn: AmountText;
  moneyOut: AmountText;
  closing: AmountText;
  onStatement: AmountText;
  rows: BookRow[];
};

export const useBook = (accountId: string, from: string, to: string) =>
  useQuery({
    queryKey: ["accounts", "book", accountId, from, to],
    queryFn: () =>
      api<Book>(`/accounts/book?${new URLSearchParams({ accountId, from, to }).toString()}`),
    enabled: accountId !== "",
    placeholderData: keepPreviousData,
  });

/** The tick shows at once, so a whole statement can be gone through without waiting. */
export function useMatch() {
  const client = useQueryClient();
  const books = { queryKey: ["accounts", "book"] };
  return useMutation({
    mutationFn: ({ id, matched }: { id: string; matched: boolean }) =>
      api(`/accounts/book/${id}/match`, { method: "POST", body: { matched } }),
    onMutate: async ({ id, matched }) => {
      await client.cancelQueries(books);
      client.setQueriesData<Book>(books, (book) => {
        const rows = book?.rows.map((row) => (row.id === id ? { ...row, matched } : row));
        return book && rows && { ...book, rows };
      });
    },
    onSettled: () => client.invalidateQueries(books),
  });
}

export type Journal = {
  id: string;
  number: string;
  date: string;
  sourceType: string;
  sourceId: string;
  sourceNumber: string | null;
  note: string | null;
  isReversal: boolean;
  amount: AmountText;
  lines: { id: string; debit: AmountText; credit: AmountText; account: NamedAccount }[];
};

export const useJournals = (params: URLSearchParams) => {
  const query = pickParams(params, ["search", "accountId", "from", "to", "order", "page"]);
  return useQuery({
    queryKey: ["accounts", "journals", query],
    queryFn: () => apiPage<Journal>(`/accounts/journals?${query}`),
    placeholderData: keepPreviousData,
  });
};

export type Closing = {
  closedThrough: string | null;
  /** The last day of the month before this one. */
  next: string;
  waiting: number;
  checks: {
    key: "balance" | "stock" | "dealers" | "suppliers" | "employees";
    books: AmountText;
    lists: AmountText;
    agrees: boolean;
  }[];
};
export const useClosing = () =>
  useQuery({
    queryKey: ["accounts", "closing"],
    queryFn: () => api<Closing>("/accounts/closing"),
  });
export const useCloseBooks = () =>
  useChange((body: { through: string | null; reason: string }) =>
    api("/accounts/closing", { method: "POST", body }),
  );

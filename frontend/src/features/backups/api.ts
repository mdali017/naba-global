import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, apiPage, type Page } from "@/lib/api-client";
import type { AmountText } from "@/lib/formatters";
import type { SuccessText } from "@/lib/success";
import type en from "@/messages/en.json";

export type BackupProblem = keyof typeof en.Backups.problems;

export type Backup = {
  id: string;
  status: "RUNNING" | "DONE" | "FAILED";
  startedAt: string;
  finishedAt: string | null;
  /** In bytes. */
  size: number | null;
  error: BackupProblem | null;
  /** Empty when it was made by itself. */
  by: string | null;
};

export type RestoreStatus = "PENDING" | "RUNNING" | "REJECTED" | "DONE" | "FAILED";
/** Why it was rejected or failed, or how many rows the copy has. */
export type RestoreResult = { reason?: string; error?: BackupProblem; rows?: number } | null;

export type RestoreRequest = {
  id: string;
  status: RestoreStatus;
  reason: string;
  createdAt: string;
  decidedAt: string | null;
  by: string | null;
  /** When the backup was made. */
  takenAt: string;
  result: RestoreResult;
};

export type BackupList = Page<Backup> & {
  /** Whether this server makes backups at all. */
  isReady: boolean;
  keepDays: number;
  requests: RestoreRequest[];
};

export const countKeys = [
  "products",
  "dealers",
  "suppliers",
  "employees",
  "orders",
  "invoices",
  "payments",
  "purchaseOrders",
  "productions",
  "journals",
] as const;
export const figureKeys = ["money", "stock", "dealers", "suppliers", "employees"] as const;

export type Snapshot = {
  counts: Record<(typeof countKeys)[number], number>;
  /** Missing for users who do not see the books. */
  figures?: Record<(typeof figureKeys)[number], AmountText>;
};
export type BackupDetail = Backup & { then?: Snapshot; now?: Snapshot };

const key = "backups";
const isRunning = ({ status }: { status: string }) => status === "RUNNING";
/** Looks again every two seconds, but only until what is running has come to its end. */
export const whileRunning = (rows: { status: string }[] = []) => (rows.some(isRunning) ? 2000 : false);

export function useBackups(params: URLSearchParams) {
  const page = params.get("page") ?? "1";
  return useQuery({
    queryKey: [key, "list", page],
    queryFn: async () => (await apiPage<Backup>(`/backups?page=${page}`)) as BackupList,
    placeholderData: keepPreviousData,
    refetchInterval: ({ state }) =>
      whileRunning(state.data && [...state.data.rows, ...state.data.requests]),
  });
}

export const useBackup = (id: string) =>
  useQuery({
    queryKey: [key, "one", id],
    queryFn: () => api<BackupDetail>(`/backups/${id}`),
    refetchInterval: ({ state }) => whileRunning(state.data && [state.data]),
  });

function useChange<Input>(change: (input: Input) => Promise<unknown>, success?: SuccessText) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: change,
    meta: { success },
    onSuccess: () => void client.invalidateQueries(),
  });
}

/** The list itself shows how far the backup is. */
export const useMakeBackup = () => useChange(() => api("/backups", { method: "POST" }));

export const useAskRestore = (id: string) =>
  useChange(
    (body: { id: string; reason: string }) =>
      api(`/backups/${id}/restore`, { method: "POST", body }),
    "asked",
  );

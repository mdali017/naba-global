import {
  keepPreviousData,
  type MutationMeta,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import type { AuditRecord } from "@/features/audit-log/api";
import {
  type RestoreRequest,
  type RestoreStatus,
  whileRunning,
} from "@/features/backups/api";
import type { PasswordLink } from "@/features/users/types";
import { api, apiPage } from "@/lib/api-client";
import type { ActionInput } from "@/lib/document-api";
import { stepDone } from "@/lib/success";
import { pickParams } from "@/lib/use-list-params";

export type Company = {
  id: string;
  name: string;
  status: "ACTIVE" | "SUSPENDED";
  plan: { id: string; name: string; userLimit: number | null } | null;
  /** Wins over the limit of the plan. */
  userLimit: number | null;
  paidUntil: string | null;
  graceDays: number;
  access: "full" | "grace" | "readOnly";
  users: number;
  /** Set for a company that came out of a backup of another one. */
  copyOf: { id: string; name: string; status: Company["status"]; takenAt: string } | null;
};

export type CompanyDetail = Company & {
  admins: { name: string; email: string; status: "active" | "invited" | "inactive" }[];
  support: { reason: string; expiresAt: string } | null;
};

export type CompanyInput = {
  name: string;
  planId: string | null;
  userLimit: number | null;
  paidUntil: string | null;
  graceDays: number;
  adminName?: string;
  adminEmail?: string;
};

export type Plan = {
  id: string;
  name: string;
  userLimit: number | null;
  disabledModules: string[];
  companies: number;
};
export type PlanInput = { name: string; userLimit: number | null; disabledModules: string[] };

/** The same as in the API's src/config/permissions.ts. */
export const optionalModules = [
  "production",
  "pricingRules",
  "employees",
  "salaryPayments",
] as const;

export type Activity = AuditRecord & { company: { name: string } | null };

const key = "platform";

export function useCompanies(params: URLSearchParams) {
  const query = pickParams(params, ["search", "status", "page"]);
  return useQuery({
    queryKey: [key, "companies", query],
    queryFn: () => apiPage<Company>(`/platform/companies?${query}`),
    placeholderData: keepPreviousData,
  });
}

export const useCompany = (id: string) =>
  useQuery({
    queryKey: [key, "company", id],
    queryFn: () => api<CompanyDetail>(`/platform/companies/${id}`),
  });

export const usePlans = () =>
  useQuery({ queryKey: [key, "plans"], queryFn: () => api<Plan[]>("/platform/plans") });

export function useActivity(params: URLSearchParams) {
  const query = pickParams(params, ["page"]);
  return useQuery({
    queryKey: [key, "activity", query],
    queryFn: () => apiPage<Activity>(`/platform/activity?${query}`),
    placeholderData: keepPreviousData,
    staleTime: 0,
  });
}

export const restoreStatuses = [
  "PENDING",
  "RUNNING",
  "DONE",
  "REJECTED",
  "FAILED",
] as const satisfies RestoreStatus[];

export type Restore = RestoreRequest & {
  company: { id: string; name: string; status: Company["status"] };
  /** In bytes. */
  size: number;
  decidedBy: string | null;
  copy: { id: string; status: Company["status"] } | null;
};

export function useRestores(params: URLSearchParams) {
  const query = pickParams(params, ["status", "page"]);
  return useQuery({
    queryKey: [key, "restores", query],
    queryFn: () => apiPage<Restore>(`/platform/restores?${query}`),
    placeholderData: keepPreviousData,
    refetchInterval: ({ state }) => whileRunning(state.data?.rows),
  });
}

type Health = {
  databaseMs: number;
  active: number;
  suspended: number;
  users: number;
  /** Active companies whose last good backup is older than two days. */
  withoutBackup: number;
};
export const useHealth = () =>
  useQuery({ queryKey: [key, "health"], queryFn: () => api<Health>("/platform/health") });

/** Without `success` for what opens a password link or another page. */
function usePlatformChange<Input, Result>(
  change: (input: Input) => Promise<Result>,
  success?: MutationMeta["success"],
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: change,
    meta: { success },
    onSuccess: () => void client.invalidateQueries({ queryKey: [key] }),
  });
}

export const useAddCompany = () =>
  usePlatformChange((body: CompanyInput) =>
    api<{ id: string; passwordLink: PasswordLink }>("/platform/companies", {
      method: "POST",
      body,
    }),
  );

export const useSaveCompany = (id: string) =>
  usePlatformChange(
    (body: CompanyInput) => api(`/platform/companies/${id}`, { method: "PATCH", body }),
    "saved",
  );

export const useSetStatus = (id: string) =>
  usePlatformChange(
    ({ active, reason }: { active: boolean; reason: string }) =>
      api(`/platform/companies/${id}/${active ? "activate" : "suspend"}`, {
        method: "POST",
        body: { reason },
      }),
    "saved",
  );

export const useInviteAdmin = (id: string) =>
  usePlatformChange((body: { name: string; email: string }) =>
    api<PasswordLink>(`/platform/companies/${id}/invite`, { method: "POST", body }),
  );

export const useOpenSupport = (id: string) =>
  usePlatformChange(() => api(`/platform/companies/${id}/support`, { method: "POST" }));

export const useDecideRestore = (id: string) =>
  usePlatformChange(
    ({ path, body = {} }: ActionInput) =>
      api(`/platform/restores/${id}/${path}`, { method: "POST", body }),
    (_result: unknown, { path }: ActionInput) => stepDone(path),
  );

export const useSavePlan = (id?: string) =>
  usePlatformChange(
    (body: PlanInput) =>
      id
        ? api(`/platform/plans/${id}`, { method: "PATCH", body })
        : api("/platform/plans", { method: "POST", body }),
    id ? "saved" : "added",
  );

export const useDeletePlan = () =>
  usePlatformChange(
    (id: string) => api(`/platform/plans/${id}`, { method: "DELETE" }),
    "deleted",
  );

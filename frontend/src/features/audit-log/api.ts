import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api, apiPage } from "@/lib/api-client";
import { pickParams } from "@/lib/use-list-params";

export type AuditRecord = {
  id: string;
  createdAt: string;
  action: string;
  targetType: string;
  targetId: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  reason: string | null;
  ip: string | null;
  actor: { id: string; name: string } | null;
};

export function useAuditLog(params: URLSearchParams) {
  const query = pickParams(params, ["from", "to", "area", "actorId", "order", "page"]);
  return useQuery({
    queryKey: ["audit-log", query],
    queryFn: () => apiPage<AuditRecord>(`/audit-log?${query}`),
    placeholderData: keepPreviousData,
    // Other people's work adds to it all the time.
    staleTime: 0,
  });
}

export const useAuditActors = () =>
  useQuery({
    queryKey: ["audit-actors"],
    queryFn: () => api<{ id: string; name: string }[]>("/audit-log/actors"),
  });

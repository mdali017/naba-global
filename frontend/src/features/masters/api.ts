import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api-client";

export const masterKinds = [
  "category",
  "brand",
  "size",
  "shade",
  "unit",
  "price_list",
  "territory",
  "department",
  "designation",
] as const;
export type MasterKind = (typeof masterKinds)[number];

export type MasterInput = { name: string; isActive: boolean };
export type MasterValue = MasterInput & { id: string };

/** One of the company's own lists, for a form or the settings page. */
export const useMasters = (kind: MasterKind) =>
  useQuery({
    queryKey: ["masters", kind],
    queryFn: () => api<MasterValue[]>(`/masters/${kind}`),
  });

function useMasterChange<Input>(kind: MasterKind, change: (input: Input) => Promise<unknown>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: change,
    onSuccess: () => void client.invalidateQueries({ queryKey: ["masters", kind] }),
  });
}

export const useSaveMaster = (kind: MasterKind, id?: string) =>
  useMasterChange(kind, (body: MasterInput) =>
    id
      ? api(`/masters/${kind}/${id}`, { method: "PATCH", body })
      : api(`/masters/${kind}`, { method: "POST", body }),
  );

export const useDeleteMaster = (kind: MasterKind) =>
  useMasterChange(kind, (id: string) => api(`/masters/${kind}/${id}`, { method: "DELETE" }));

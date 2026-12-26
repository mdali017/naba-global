import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, apiPage } from "@/lib/api-client";
import type { SuccessText } from "@/lib/success";
import { pickParams } from "@/lib/use-list-params";
import type { PasswordLink, PermissionModule, Role, RoleInput, User, UserInput } from "./types";

const listParams = ["search", "status", "roleId", "sort", "order", "page"];

export function useUsers(params: URLSearchParams) {
  const query = pickParams(params, listParams);
  return useQuery({
    queryKey: ["users", query],
    queryFn: () => apiPage<User>(`/users?${query}`),
    placeholderData: keepPreviousData,
  });
}

export const useRoles = () =>
  useQuery({ queryKey: ["roles"], queryFn: () => api<Role[]>("/roles") });

export const useRole = (id: string) =>
  useQuery({ queryKey: ["roles", id], queryFn: () => api<Role>(`/roles/${id}`) });

export const usePermissionModules = () =>
  useQuery({
    queryKey: ["permission-modules"],
    queryFn: () => api<PermissionModule[]>("/roles/permissions"),
    staleTime: Infinity,
  });

/**
 * A change to users also changes how many users a role has, and the other way around.
 * Without `success`: a new password link opens a dialog of its own.
 */
function useChange<Input, Result>(
  change: (input: Input) => Promise<Result>,
  success?: SuccessText,
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: change,
    meta: { success },
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["users"] });
      void client.invalidateQueries({ queryKey: ["roles"] });
    },
  });
}

type NewUser = { id: string; passwordLink: PasswordLink };

export const useCreateUser = () =>
  useChange((body: UserInput) => api<NewUser>("/users", { method: "POST", body }));

export const useUpdateUser = () =>
  useChange(
    ({ id, ...body }: UserInput & { id: string }) => api(`/users/${id}`, { method: "PATCH", body }),
    "saved",
  );

export const useSetUserActive = () =>
  useChange(
    ({ id, active }: { id: string; active: boolean }) =>
      api(`/users/${id}/${active ? "activate" : "deactivate"}`, { method: "POST" }),
    "saved",
  );

export const useCreatePasswordLink = () =>
  useChange((id: string) => api<PasswordLink>(`/users/${id}/password-link`, { method: "POST" }));

export const useSaveRole = (id?: string) =>
  useChange(
    (body: RoleInput) =>
      id ? api(`/roles/${id}`, { method: "PATCH", body }) : api("/roles", { method: "POST", body }),
    id ? "saved" : "added",
  );

export const useDeleteRole = () =>
  useChange((id: string) => api(`/roles/${id}`, { method: "DELETE" }), "deleted");

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, apiPage } from "@/lib/api-client";
import type { PasswordLink, PermissionModule, Role, RoleInput, User, UserInput } from "./types";

const listParams = ["search", "status", "roleId", "sort", "order", "page"];

export function useUsers(params: URLSearchParams) {
  const query = new URLSearchParams([...params].filter(([name]) => listParams.includes(name)));
  return useQuery({
    queryKey: ["users", query.toString()],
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

/** A change to users also changes how many users a role has, and the other way around. */
function useChange<Input, Result>(change: (input: Input) => Promise<Result>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: change,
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
  useChange(({ id, ...body }: UserInput & { id: string }) =>
    api(`/users/${id}`, { method: "PATCH", body }),
  );

export const useSetUserActive = () =>
  useChange(({ id, active }: { id: string; active: boolean }) =>
    api(`/users/${id}/${active ? "activate" : "deactivate"}`, { method: "POST" }),
  );

export const useCreatePasswordLink = () =>
  useChange((id: string) => api<PasswordLink>(`/users/${id}/password-link`, { method: "POST" }));

export const useSaveRole = (id?: string) =>
  useChange((body: RoleInput) =>
    id ? api(`/roles/${id}`, { method: "PATCH", body }) : api("/roles", { method: "POST", body }),
  );

export const useDeleteRole = () =>
  useChange((id: string) => api(`/roles/${id}`, { method: "DELETE" }));

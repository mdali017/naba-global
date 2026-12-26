import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api-client";

export type ProfileInput = {
  name: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  bin: string | null;
  tin: string | null;
  financialYearStart: number;
  invoiceTerms: string | null;
  documentFooter: string | null;
};
export type Profile = ProfileInput & { logoId: string | null };

export type NumberingInput = { prefix: string; digits: number; nextNumber: number };
export type Numbering = NumberingInput & { type: string };

export const useProfile = () =>
  useQuery({ queryKey: ["settings", "profile"], queryFn: () => api<Profile>("/settings/profile") });

export const useNumbering = () =>
  useQuery({
    queryKey: ["settings", "numbering"],
    queryFn: () => api<Numbering[]>("/settings/numbering"),
  });

function useSettingsChange<Input>(change: (input: Input) => Promise<unknown>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: change,
    meta: { success: "saved" },
    onSuccess: () => void client.invalidateQueries({ queryKey: ["settings"] }),
  });
}

export const useSaveProfile = () =>
  useSettingsChange((body: ProfileInput) => api("/settings/profile", { method: "PATCH", body }));

/** A file replaces the logo, null removes it. */
export const useSaveLogo = () =>
  useSettingsChange((file: File | null) =>
    file
      ? api("/settings/logo", { method: "PUT", body: file })
      : api("/settings/logo", { method: "DELETE" }),
  );

export const useSaveNumbering = (type: string) =>
  useSettingsChange((body: NumberingInput) =>
    api(`/settings/numbering/${type}`, { method: "PATCH", body }),
  );

export type ModuleSetting = { module: string; hidden: boolean; inPlan: boolean };

export const useModules = () =>
  useQuery({
    queryKey: ["settings", "modules"],
    queryFn: () => api<ModuleSetting[]>("/settings/modules"),
  });

export const useSaveModules = () =>
  useSettingsChange((hidden: string[]) =>
    api("/settings/modules", { method: "PATCH", body: { hidden } }),
  );

export type SupportGrant = {
  id: string;
  reason: string;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
  user: { name: string };
};

export const useSupportGrants = () =>
  useQuery({
    queryKey: ["settings", "support"],
    queryFn: () => api<SupportGrant[]>("/settings/support"),
  });

export const useGrantSupport = () =>
  useSettingsChange((body: { reason: string; hours: number }) =>
    api("/settings/support", { method: "POST", body }),
  );

export const useRevokeSupport = () =>
  useSettingsChange((id: string) => api(`/settings/support/${id}/revoke`, { method: "POST" }));

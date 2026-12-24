"use client";

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import type { ComponentProps } from "react";
import { SelectField } from "@/components/ui/select-field";
import { api } from "@/lib/api-client";
import { useSession } from "@/lib/session-context";

export type SupplierOption = { id: string; code: string; name: string; paymentDays: number };

export function useSupplierOptions() {
  const enabled = useSession().permissions.includes("suppliers.view");
  return useQuery({
    queryKey: ["suppliers", "options"],
    queryFn: () => api<SupplierOption[]>("/suppliers/options"),
    enabled,
  });
}

type SupplierSelectProps = Omit<ComponentProps<typeof SelectField>, "options" | "label"> & {
  /** The saved choice. It stays available, also when it was switched off since. */
  current?: { id: string; name: string };
};

export function SupplierSelect({ current, ...props }: SupplierSelectProps) {
  const t = useTranslations("Documents");
  const { data = [] } = useSupplierOptions();
  const missing = current && !data.some((row) => row.id === current.id);
  return (
    <SelectField
      label={t("supplier")}
      options={[
        { value: "", label: t("chooseSupplier") },
        ...(missing ? [{ value: current.id, label: current.name }] : []),
        ...data.map(({ id, code, name }) => ({ value: id, label: `${name} (${code})` })),
      ]}
      required
      {...props}
    />
  );
}

/** The same list as a filter above a table. Hidden from users who may not see suppliers. */
export function SupplierFilter({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const t = useTranslations("Documents");
  const listT = useTranslations("List");
  const { data } = useSupplierOptions();
  if (!data) return null;
  return (
    <SelectField
      label={t("supplier")}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      options={[
        { value: "", label: listT("all") },
        ...data.map(({ id, name }) => ({ value: id, label: name })),
      ]}
    />
  );
}

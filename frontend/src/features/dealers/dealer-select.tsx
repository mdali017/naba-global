"use client";

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import type { ComponentProps } from "react";
import { SelectField } from "@/components/ui/select-field";
import { api } from "@/lib/api-client";
import { useSession } from "@/lib/session-context";
import type { CreditMode } from "./api";

export type DealerOption = {
  id: string;
  code: string;
  name: string;
  creditMode: CreditMode;
  creditDays: number;
};

export function useDealerOptions() {
  const enabled = useSession().permissions.includes("dealers.view");
  return useQuery({
    queryKey: ["dealers", "options"],
    queryFn: () => api<DealerOption[]>("/dealers/options"),
    enabled,
  });
}

type DealerSelectProps = Omit<ComponentProps<typeof SelectField>, "options" | "label"> & {
  /** The saved choice. It stays available, also when it was switched off since. */
  current?: { id: string; name: string };
};

export function DealerSelect({ current, ...props }: DealerSelectProps) {
  const t = useTranslations("Sales");
  const { data = [] } = useDealerOptions();
  const missing = current && !data.some((row) => row.id === current.id);
  return (
    <SelectField
      label={t("dealer")}
      options={[
        { value: "", label: t("chooseDealer") },
        ...(missing ? [{ value: current.id, label: current.name }] : []),
        ...data.map(({ id, code, name }) => ({ value: id, label: `${name} (${code})` })),
      ]}
      required
      {...props}
    />
  );
}

/** The same list as a filter above a table. Hidden from users who may not see dealers. */
export function DealerFilter({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const t = useTranslations("Sales");
  const listT = useTranslations("List");
  const { data } = useDealerOptions();
  if (!data) return null;
  return (
    <SelectField
      label={t("dealer")}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      options={[
        { value: "", label: listT("all") },
        ...data.map(({ id, code, name }) => ({ value: id, label: `${name} (${code})` })),
      ]}
    />
  );
}

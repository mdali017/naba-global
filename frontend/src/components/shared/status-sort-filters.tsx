"use client";

import { useTranslations } from "next-intl";
import { SelectField } from "@/components/ui/select-field";

type Props = {
  params: URLSearchParams;
  change: (changes: Record<string, string>) => void;
  /** Such as "name:asc". The first one is what the API does by itself. */
  sorts: { value: string; label: string }[];
};

/** The two filters that every list of records has. */
export function StatusSortFilters({ params, change, sorts }: Props) {
  const t = useTranslations("List");
  const usersT = useTranslations("Users");
  const statusT = useTranslations("UserStatus");
  const sort = params.get("sort");

  return (
    <>
      <SelectField
        label={usersT("status")}
        value={params.get("status") ?? ""}
        onChange={(event) => change({ status: event.target.value })}
        options={[
          { value: "", label: t("all") },
          { value: "active", label: statusT("active") },
          { value: "inactive", label: statusT("inactive") },
        ]}
      />
      <SelectField
        label={t("sortBy")}
        value={sort ? `${sort}:${params.get("order") ?? "asc"}` : sorts[0]?.value}
        onChange={(event) => {
          const [field = "", order = ""] = event.target.value.split(":");
          change({ sort: field, order });
        }}
        options={sorts}
      />
    </>
  );
}

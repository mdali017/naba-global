"use client";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { type Column, DataTable } from "@/components/shared/data-table";
import { FilterBar } from "@/components/shared/filter-bar";
import { ListPanel } from "@/components/shared/list-panel";
import { OpenLink } from "@/components/shared/open-link";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { TwoLines } from "@/components/shared/two-lines";
import { ButtonLink } from "@/components/ui/button";
import { SelectField } from "@/components/ui/select-field";
import { useFormatters } from "@/lib/use-formatters";
import { useListParams } from "@/lib/use-list-params";
import { type Company, useCompanies, useHealth } from "./api";
import { AccessBadge, CopyBadge, StatusBadge } from "./company-badges";

export function CompaniesPage() {
  const t = useTranslations("Platform");
  const statusT = useTranslations("CompanyStatus");
  const navT = useTranslations("Nav");
  const listT = useTranslations("List");
  const tableT = useTranslations("Table");
  const usersT = useTranslations("Users");
  const format = useFormatters();
  const [params, change] = useListParams();
  const companies = useCompanies(params);
  const offset = companies.data ? (companies.data.page - 1) * companies.data.pageSize : 0;
  const { data: health } = useHealth();

  const usersOf = ({ users, userLimit, plan }: Company) => {
    const limit = userLimit ?? plan?.userLimit;
    return limit
      ? t("usersOf", { users: format.number(users), limit: format.number(limit) })
      : format.number(users);
  };

  const columns: Column<Company>[] = [
    {
      key: "serial",
      header: tableT("serial"),
      nowrap: true,
      cell: (_, index) => format.number(offset + index + 1),
    },
    {
      key: "name",
      header: t("name"),
      cell: (row) => (
        <TwoLines first={row.name} second={row.copyOf && <CopyBadge copyOf={row.copyOf} />} />
      ),
    },
    { key: "plan", header: t("plan"), cell: (row) => row.plan?.name ?? "–" },
    { key: "users", header: t("users"), cell: usersOf },
    {
      key: "paid",
      header: t("paidUntil"),
      nowrap: true,
      cell: (row) => (row.paidUntil ? format.date(row.paidUntil) : "–"),
    },
    { key: "access", header: t("access"), cell: (row) => <AccessBadge access={row.access} /> },
    { key: "status", header: t("status"), cell: (row) => <StatusBadge status={row.status} /> },
    {
      key: "actions",
      header: usersT("actions"),
      align: "end",
      cell: (row) => <OpenLink href={`/platform/companies/${row.id}`} name={row.name} />,
    },
  ];

  return (
    <>
      <PageHeader
        title={navT("companies")}
        actions={
          <ButtonLink href="/platform/companies/new">
            <Plus aria-hidden className="size-4" />
            {t("addCompany")}
          </ButtonLink>
        }
      />
      {health && (
        <div className="mb-4 grid grid-cols-1 gap-4 min-[22.5rem]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          <StatCard label={t("active")} value={format.number(health.active)} />
          <StatCard label={t("suspended")} value={format.number(health.suspended)} />
          <StatCard label={t("allUsers")} value={format.number(health.users)} />
          <StatCard label={t("withoutBackup")} value={format.number(health.withoutBackup)} />
          <StatCard
            label={t("database")}
            value={t("ms", { count: format.number(health.databaseMs) })}
          />
        </div>
      )}
      <ListPanel
        label={navT("companies")}
        query={companies}
        onPage={(page) => change({ page: String(page) })}
        filtered={params.has("search") || params.has("status")}
        onClear={() => change({ search: "", status: "" })}
        filters={
          <FilterBar
            search={params.get("search") ?? ""}
            searchHint={t("searchHint")}
            onSearch={(search) => change({ search })}
          >
            <SelectField
              label={t("status")}
              value={params.get("status") ?? ""}
              onChange={(event) => change({ status: event.target.value })}
              options={[
                { value: "", label: listT("all") },
                { value: "ACTIVE", label: statusT("ACTIVE") },
                { value: "SUSPENDED", label: statusT("SUSPENDED") },
              ]}
            />
          </FilterBar>
        }
      >
        {(rows) => (
          <DataTable
            caption={navT("companies")}
            columns={columns}
            rows={rows}
            rowKey={(row) => row.id}
          />
        )}
      </ListPanel>
    </>
  );
}

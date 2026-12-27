"use client";

import { useTranslations } from "next-intl";
import { ActiveBadge } from "@/components/shared/active-badge";
import { useBalanceText } from "@/components/shared/balance";
import { type Column, DataTable } from "@/components/shared/data-table";
import { FilterBar } from "@/components/shared/filter-bar";
import { ListActions } from "@/components/shared/list-actions";
import { ListPanel } from "@/components/shared/list-panel";
import { OpenLink } from "@/components/shared/open-link";
import { PageHeader } from "@/components/shared/page-header";
import { StatusSortFilters } from "@/components/shared/status-sort-filters";
import { TwoLines } from "@/components/shared/two-lines";
import { useFormatters } from "@/lib/use-formatters";
import { useListParams } from "@/lib/use-list-params";
import { type Supplier, suppliersApi } from "./api";

export function SuppliersPage() {
  const t = useTranslations("Suppliers");
  const dealersT = useTranslations("Dealers");
  const navT = useTranslations("Nav");
  const tableT = useTranslations("Table");
  const usersT = useTranslations("Users");
  const commonT = useTranslations("Common");
  const format = useFormatters();
  const balanceText = useBalanceText("suppliers");
  const [params, change] = useListParams();
  const suppliers = suppliersApi.useList(params);
  const offset = suppliers.data ? (suppliers.data.page - 1) * suppliers.data.pageSize : 0;
  const exportPath = suppliersApi.useExportPath(params);

  const columns: Column<Supplier>[] = [
    {
      key: "serial",
      header: tableT("serial"),
      nowrap: true,
      cell: (_, index) => format.number(offset + index + 1),
    },
    {
      key: "name",
      header: usersT("name"),
      cell: (row) => (
        <TwoLines first={row.name} second={[row.code, row.mobile].filter(Boolean).join(" · ")} />
      ),
    },
    { key: "contact", header: dealersT("contactPerson"), cell: (row) => row.contactPerson ?? "–" },
    {
      key: "balance",
      header: t("balance"),
      align: "end",
      cell: (row) => {
        const { label, amount } = balanceText(row.balance);
        return <TwoLines first={amount} second={label} />;
      },
    },
    {
      key: "status",
      header: usersT("status"),
      cell: (row) => <ActiveBadge active={row.isActive} />,
    },
    {
      key: "actions",
      header: usersT("actions"),
      align: "end",
      cell: (row) => <OpenLink href={`/suppliers/${row.id}`} name={row.name} />,
    },
  ];

  return (
    <>
      <PageHeader
        title={navT("suppliers")}
        actions={
          <ListActions
            module="suppliers"
            title={t("importTitle")}
            addLabel={t("add")}
            exportPath={exportPath}
          />
        }
      />
      <ListPanel
        label={navT("suppliers")}
        query={suppliers}
        onPage={(page) => change({ page: String(page) })}
        filtered={params.has("search") || params.has("status")}
        onClear={() => change({ search: "", status: "" })}
        filters={
          <FilterBar
            search={params.get("search") ?? ""}
            searchHint={dealersT("searchHint")}
            onSearch={(search) => change({ search })}
          >
            <StatusSortFilters
              params={params}
              change={change}
              sorts={[
                { value: "name:asc", label: usersT("sort.name:asc") },
                { value: "name:desc", label: usersT("sort.name:desc") },
                { value: "code:asc", label: commonT("code") },
                { value: "createdAt:desc", label: usersT("sort.createdAt:desc") },
              ]}
            />
          </FilterBar>
        }
      >
        {(rows) => (
          <DataTable
            caption={navT("suppliers")}
            columns={columns}
            rows={rows}
            rowKey={(row) => row.id}
          />
        )}
      </ListPanel>
    </>
  );
}

"use client";

import { useLocale, useTranslations } from "next-intl";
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
import { SelectField } from "@/components/ui/select-field";
import { MasterFilter } from "@/features/masters/master-select";
import { useFormatters } from "@/lib/use-formatters";
import { useListParams } from "@/lib/use-list-params";
import { type Dealer, dealersApi, useExecutives, usePlaces } from "./api";

const filters = ["search", "status", "division", "district", "territoryId", "salesExecutiveId"];

export function DealersPage() {
  const t = useTranslations("Dealers");
  const navT = useTranslations("Nav");
  const listT = useTranslations("List");
  const tableT = useTranslations("Table");
  const usersT = useTranslations("Users");
  const locale = useLocale();
  const format = useFormatters();
  const balanceText = useBalanceText("dealers");
  const [params, change] = useListParams();
  const dealers = dealersApi.useList(params);
  const offset = dealers.data ? (dealers.data.page - 1) * dealers.data.pageSize : 0;
  const exportPath = dealersApi.useExportPath(params);
  const { data: places = [] } = usePlaces();
  const { data: executives = [] } = useExecutives();
  const division = places.find(({ code }) => code === params.get("division"));

  const districtName = (dealer: Dealer) =>
    places
      .find(({ code }) => code === dealer.division)
      ?.districts.find(({ code }) => code === dealer.district)?.[locale];

  const columns: Column<Dealer>[] = [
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
        <TwoLines first={row.name} second={[row.code, row.mobile].filter(Boolean).join(" · ")} />
      ),
    },
    {
      key: "place",
      header: t("place"),
      cell: (row) => (
        <TwoLines first={districtName(row) ?? "–"} second={row.territory?.name} />
      ),
    },
    {
      key: "executive",
      header: t("salesExecutive"),
      cell: (row) => row.salesExecutive?.name ?? "–",
    },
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
      cell: (row) => <OpenLink href={`/dealers/${row.id}`} name={row.name} />,
    },
  ];

  return (
    <>
      <PageHeader
        title={navT("dealers")}
        actions={
          <ListActions
            module="dealers"
            title={t("importTitle")}
            addLabel={t("add")}
            exportPath={exportPath}
          />
        }
      />
      <ListPanel
        label={navT("dealers")}
        query={dealers}
        onPage={(page) => change({ page: String(page) })}
        filtered={filters.some((name) => params.has(name))}
        onClear={() => change(Object.fromEntries(filters.map((name) => [name, ""])))}
        filters={
          <FilterBar
            search={params.get("search") ?? ""}
            searchHint={t("searchHint")}
            onSearch={(search) => change({ search })}
          >
            <SelectField
              label={t("division")}
              value={params.get("division") ?? ""}
              onChange={(event) => change({ division: event.target.value, district: "" })}
              options={[
                { value: "", label: listT("all") },
                ...places.map((place) => ({ value: place.code, label: place[locale] })),
              ]}
            />
            <SelectField
              label={t("district")}
              value={params.get("district") ?? ""}
              disabled={!division}
              onChange={(event) => change({ district: event.target.value })}
              options={[
                { value: "", label: listT("all") },
                ...(division?.districts ?? []).map((place) => ({
                  value: place.code,
                  label: place[locale],
                })),
              ]}
            />
            <MasterFilter
              kind="territory"
              label={t("territory")}
              allLabel={listT("all")}
              value={params.get("territoryId") ?? ""}
              onChange={(event) => change({ territoryId: event.target.value })}
            />
            <SelectField
              label={t("salesExecutive")}
              value={params.get("salesExecutiveId") ?? ""}
              onChange={(event) => change({ salesExecutiveId: event.target.value })}
              options={[
                { value: "", label: listT("all") },
                ...executives.map(({ id, name }) => ({ value: id, label: name })),
              ]}
            />
            <StatusSortFilters
              params={params}
              change={change}
              sorts={[
                { value: "name:asc", label: usersT("sort.name:asc") },
                { value: "name:desc", label: usersT("sort.name:desc") },
                { value: "code:asc", label: t("code") },
                { value: "createdAt:desc", label: usersT("sort.createdAt:desc") },
              ]}
            />
          </FilterBar>
        }
      >
        {(rows) => (
          <DataTable
            caption={navT("dealers")}
            columns={columns}
            rows={rows}
            rowKey={(row) => row.id}
          />
        )}
      </ListPanel>
    </>
  );
}

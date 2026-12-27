"use client";

import { useTranslations } from "next-intl";
import { ActiveBadge } from "@/components/shared/active-badge";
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
import { itemTypes, type Product, productsApi } from "./api";

const filters = ["search", "status", "type", "categoryId", "brandId"];

export function ProductsPage() {
  const t = useTranslations("Products");
  const typeT = useTranslations("ItemTypes");
  const navT = useTranslations("Nav");
  const listT = useTranslations("List");
  const tableT = useTranslations("Table");
  const usersT = useTranslations("Users");
  const format = useFormatters();
  const [params, change] = useListParams();
  const products = productsApi.useList(params);
  const exportPath = productsApi.useExportPath(params);
  const offset = products.data ? (products.data.page - 1) * products.data.pageSize : 0;

  const columns: Column<Product>[] = [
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
        <TwoLines
          first={row.name}
          second={[row.sku, row.size?.name, row.shade?.name].filter(Boolean).join(" · ")}
        />
      ),
    },
    { key: "type", header: t("type"), cell: (row) => typeT(row.type) },
    { key: "category", header: t("category"), cell: (row) => row.category?.name ?? "–" },
    {
      key: "price",
      header: t("dealerPrice"),
      align: "end",
      cell: (row) => format.money(row.dealerPrice),
    },
    {
      key: "stock",
      header: t("available"),
      align: "end",
      cell: (row) => `${format.number(row.stock.available)} ${row.unit.name}`,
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
      cell: (row) => <OpenLink href={`/products/${row.id}`} name={row.name} />,
    },
  ];

  return (
    <>
      <PageHeader
        title={navT("products")}
        actions={
          <ListActions
            module="products"
            title={t("importTitle")}
            addLabel={t("add")}
            exportPath={exportPath}
          />
        }
      />
      <ListPanel
        label={navT("products")}
        query={products}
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
              label={t("type")}
              value={params.get("type") ?? ""}
              onChange={(event) => change({ type: event.target.value })}
              options={[
                { value: "", label: listT("all") },
                ...itemTypes.map((type) => ({ value: type, label: typeT(type) })),
              ]}
            />
            <MasterFilter
              kind="category"
              label={t("category")}
              allLabel={listT("all")}
              value={params.get("categoryId") ?? ""}
              onChange={(event) => change({ categoryId: event.target.value })}
            />
            <MasterFilter
              kind="brand"
              label={t("brand")}
              allLabel={listT("all")}
              value={params.get("brandId") ?? ""}
              onChange={(event) => change({ brandId: event.target.value })}
            />
            <StatusSortFilters
              params={params}
              change={change}
              sorts={[
                { value: "name:asc", label: usersT("sort.name:asc") },
                { value: "name:desc", label: usersT("sort.name:desc") },
                { value: "sku:asc", label: t("sku") },
                { value: "createdAt:desc", label: usersT("sort.createdAt:desc") },
              ]}
            />
          </FilterBar>
        }
      >
        {(rows) => (
          <DataTable
            caption={navT("products")}
            columns={columns}
            rows={rows}
            rowKey={(row) => row.id}
          />
        )}
      </ListPanel>
    </>
  );
}

"use client";

import { Upload } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { type Column, DataTable } from "@/components/shared/data-table";
import { ExportButton } from "@/components/shared/export-button";
import { FilterBar } from "@/components/shared/filter-bar";
import { ImportDialog } from "@/components/shared/import-dialog";
import { ListPanel } from "@/components/shared/list-panel";
import { RowActions } from "@/components/shared/row-actions";
import { PageHeader } from "@/components/shared/page-header";
import { TwoLines } from "@/components/shared/two-lines";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SelectField } from "@/components/ui/select-field";
import { MasterFilter } from "@/features/masters/master-select";
import { itemTypes } from "@/features/products/api";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import { useListParams } from "@/lib/use-list-params";
import { type StockRow, useStock, useStockExportPath } from "./api";
import { InventoryTabs } from "./inventory-tabs";

const filters = ["search", "type", "categoryId", "low"];

export function StockPage() {
  const t = useTranslations("Inventory");
  const productsT = useTranslations("Products");
  const typeT = useTranslations("ItemTypes");
  const navT = useTranslations("Nav");
  const listT = useTranslations("List");
  const tableT = useTranslations("Table");
  const usersT = useTranslations("Users");
  const format = useFormatters();
  const seesCost = useSession().permissions.includes("cost.view");
  const [params, change] = useListParams();
  const stock = useStock(params);
  const offset = stock.data ? (stock.data.page - 1) * stock.data.pageSize : 0;
  const sort = `${params.get("sort") ?? "name"}:${params.get("order") ?? "asc"}`;

  const columns: Column<StockRow>[] = [
    {
      key: "serial",
      header: tableT("serial"),
      nowrap: true,
      cell: (_, index) => format.number(offset + index + 1),
    },
    {
      key: "name",
      header: productsT("name"),
      cell: (row) => (
        <TwoLines
          first={row.name}
          second={[row.sku, row.size, row.shade].filter(Boolean).join(" · ")}
        />
      ),
    },
    { key: "type", header: productsT("type"), cell: (row) => typeT(row.type) },
    {
      key: "quantity",
      header: productsT("inStock"),
      align: "end",
      cell: (row) => `${format.number(row.quantity)} ${row.unit}`,
    },
    {
      key: "available",
      header: productsT("available"),
      align: "end",
      cell: (row) => (
        <TwoLines
          first={format.number(row.available)}
          second={row.isLow && <Badge tone="danger">{t("low")}</Badge>}
        />
      ),
    },
    {
      key: "minimum",
      header: t("minimum"),
      align: "end",
      cell: (row) => format.number(row.minStock),
    },
  ];
  if (seesCost) {
    columns.push(
      {
        key: "average",
        header: t("averageCost"),
        align: "end",
        cell: (row) => format.money(row.averageCost!),
      },
      { key: "value", header: t("value"), align: "end", cell: (row) => format.money(row.value!) },
    );
  }
  columns.push({
    key: "actions",
    header: usersT("actions"),
    align: "end",
    cell: (row) => <RowActions name={row.name} viewHref={`/inventory/${row.id}`} />,
  });

  return (
    <>
      <PageHeader title={navT("inventory")} actions={<StockActions params={params} />} />
      <InventoryTabs />
      <ListPanel
        label={t("stockTab")}
        query={stock}
        onPage={(page) => change({ page: String(page) })}
        filtered={filters.some((name) => params.has(name))}
        onClear={() => change(Object.fromEntries(filters.map((name) => [name, ""])))}
        filters={
          <FilterBar
            search={params.get("search") ?? ""}
            searchHint={productsT("searchHint")}
            onSearch={(search) => change({ search })}
          >
            <SelectField
              label={productsT("type")}
              value={params.get("type") ?? ""}
              onChange={(event) => change({ type: event.target.value })}
              options={[
                { value: "", label: listT("all") },
                ...itemTypes.map((type) => ({ value: type, label: typeT(type) })),
              ]}
            />
            <MasterFilter
              kind="category"
              label={productsT("category")}
              allLabel={listT("all")}
              value={params.get("categoryId") ?? ""}
              onChange={(event) => change({ categoryId: event.target.value })}
            />
            <SelectField
              label={t("level")}
              value={params.get("low") ?? ""}
              onChange={(event) => change({ low: event.target.value })}
              options={[
                { value: "", label: listT("all") },
                { value: "true", label: t("low") },
              ]}
            />
            <SelectField
              label={listT("sortBy")}
              value={sort}
              onChange={(event) => {
                const [field = "", order = ""] = event.target.value.split(":");
                change({ sort: field, order });
              }}
              options={[
                { value: "name:asc", label: usersT("sort.name:asc") },
                { value: "sku:asc", label: productsT("sku") },
                { value: "available:asc", label: t("leastFirst") },
                { value: "available:desc", label: t("mostFirst") },
              ]}
            />
          </FilterBar>
        }
      >
        {(rows) => (
          <DataTable
            caption={t("stockTab")}
            columns={columns}
            rows={rows}
            rowKey={(row) => row.id}
          />
        )}
      </ListPanel>
    </>
  );
}

function StockActions({ params }: { params: URLSearchParams }) {
  const t = useTranslations("Inventory");
  const { permissions } = useSession();
  const exportPath = useStockExportPath(params);
  const [importing, setImporting] = useState(false);
  const mayImport = permissions.includes("inventory.approve") && permissions.includes("cost.view");

  return (
    <div className="flex w-full flex-col gap-2 sm:w-auto">
      <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap xl:justify-end">
        {permissions.includes("inventory.export") && (
          <ExportButton path={exportPath} name="inventory" />
        )}
        {mayImport && (
          <Button variant="secondary" onClick={() => setImporting(true)}>
            <Upload aria-hidden className="size-4 shrink-0" />
            {t("importOpening")}
          </Button>
        )}
      </div>
      {importing && (
        <ImportDialog
          module="inventory"
          title={t("importOpening")}
          onClose={() => setImporting(false)}
        />
      )}
    </div>
  );
}

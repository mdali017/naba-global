"use client";

import clsx from "clsx";
import { Eye, LayoutGrid, List, Pencil, Plus, Upload } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { type Column, DataTable } from "@/components/shared/data-table";
import { ExportButton } from "@/components/shared/export-button";
import { FilterBar } from "@/components/shared/filter-bar";
import { ImportDialog } from "@/components/shared/import-dialog";
import { ListPanel } from "@/components/shared/list-panel";
import { PageHeader } from "@/components/shared/page-header";
import { RowActions } from "@/components/shared/row-actions";
import { TwoLines } from "@/components/shared/two-lines";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SelectField } from "@/components/ui/select-field";
import { MasterFilter } from "@/features/masters/master-select";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import { useListParams } from "@/lib/use-list-params";
import { type StockRow, useStock, useStockExportPath, useStockSummary } from "./api";
import { InventoryTabs } from "./inventory-tabs";
import { SetStockModal } from "./set-stock-modal";

const filters = ["search", "categoryId", "low"];

export function StockPage() {
  const t = useTranslations("Inventory");
  const productsT = useTranslations("Products");
  const navT = useTranslations("Nav");
  const listT = useTranslations("List");
  const tableT = useTranslations("Table");
  const usersT = useTranslations("Users");
  const format = useFormatters();
  const { permissions } = useSession();
  const seesCost = permissions.includes("cost.view");
  const maySetStock =
    permissions.includes("inventory.create") && permissions.includes("inventory.approve");
  const [params, change] = useListParams();
  const scopedParams = new URLSearchParams(params);
  scopedParams.set("type", "FINISHED_GOOD");
  const stock = useStock(scopedParams);
  const summary = useStockSummary("FINISHED_GOOD");
  const [editing, setEditing] = useState<StockRow | "new" | null>(null);
  const [view, setView] = useState<"table" | "grid">("grid");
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
        <div className="space-y-1">
          <TwoLines
            first={row.name}
            second={[row.sku, row.size, row.shade].filter(Boolean).join(" · ")}
          />
          {row.processingOrders > 0 && (
            <Badge tone="info">
              {t("processingOrders", {
                count: row.processingOrders,
                qty: format.number(row.processingQuantity),
                unit: row.unit,
              })}
            </Badge>
          )}
        </div>
      ),
    },
    {
      key: "quantity",
      header: productsT("inStock"),
      align: "end",
      cell: (row) => (
        <TwoLines
          first={
            <span className="numeric font-semibold">
              {format.number(row.quantity)} {row.unit}
            </span>
          }
          second={
            Number(row.quantity) <= 0 ? (
              <Badge tone="danger">{t("outOfStock")}</Badge>
            ) : row.isLow ? (
              <Badge tone="danger">{t("low")}</Badge>
            ) : (
              <Badge tone="success">{t("inStockBadge")}</Badge>
            )
          }
        />
      ),
    },
    {
      key: "available",
      header: productsT("available"),
      align: "end",
      cell: (row) => format.number(row.available),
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
    cell: (row) => (
      <RowActions
        name={row.name}
        viewHref={`/inventory/${row.id}`}
        onEdit={maySetStock ? () => setEditing(row) : undefined}
      />
    ),
  });

  return (
    <>
      <PageHeader
        title={navT("inventory")}
        actions={
          <StockActions
            params={scopedParams}
            onSetStock={maySetStock ? () => setEditing("new") : undefined}
          />
        }
      />
      <InventoryTabs />
      {summary.data && (
        <div
          className={clsx(
            "mb-4 grid grid-cols-2 gap-3",
            seesCost ? "lg:grid-cols-5" : "lg:grid-cols-4",
          )}
        >
          <SummaryCard label={t("totalProducts")} value={format.number(summary.data.totalProducts)} />
          <SummaryCard label={t("totalQuantity")} value={format.number(summary.data.totalQuantity)} />
          <SummaryCard
            label={t("low")}
            value={format.number(summary.data.lowStockCount)}
            tone={summary.data.lowStockCount > 0 ? "warning" : undefined}
          />
          <SummaryCard
            label={t("outOfStock")}
            value={format.number(summary.data.outOfStockCount)}
            tone={summary.data.outOfStockCount > 0 ? "danger" : undefined}
          />
          {seesCost && summary.data.totalValue !== undefined && (
            <SummaryCard
              label={t("totalValue")}
              value={format.money(summary.data.totalValue)}
              className="col-span-2 lg:col-span-1"
            />
          )}
        </div>
      )}
      <ListPanel
        label={t("stockTab")}
        query={stock}
        onPage={(page) => change({ page: String(page) })}
        filtered={filters.some((name) => params.has(name))}
        onClear={() => change(Object.fromEntries(filters.map((name) => [name, ""])))}
        filters={
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <FilterBar
                search={params.get("search") ?? ""}
                searchHint={productsT("searchHint")}
                onSearch={(search) => change({ search })}
              >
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
            </div>
            <div className="shrink-0">
              <span aria-hidden className="mb-1.5 block text-sm">
                &nbsp;
              </span>
              <ViewToggle view={view} onView={setView} />
            </div>
          </div>
        }
      >
        {(rows) =>
          view === "table" ? (
            <DataTable
              caption={t("stockTab")}
              columns={columns}
              rows={rows}
              rowKey={(row) => row.id}
            />
          ) : (
            <StockGrid
              rows={rows}
              seesCost={seesCost}
              onEdit={maySetStock ? (row) => setEditing(row) : undefined}
            />
          )
        }
      </ListPanel>
      {editing && (
        <SetStockModal
          row={editing === "new" ? undefined : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}

function SummaryCard({
  label,
  value,
  tone,
  className,
}: {
  label: string;
  value: string;
  tone?: "warning" | "danger";
  className?: string;
}) {
  return (
    <div className={clsx("rounded-xl border border-border bg-surface p-4", className)}>
      <p className="text-xs font-medium text-muted">{label}</p>
      <p
        className={clsx(
          "numeric mt-1 text-xl font-semibold",
          tone === "danger" && "text-danger",
          tone === "warning" && "text-warning",
        )}
      >
        {value}
      </p>
    </div>
  );
}

function StockBadge({ row }: { row: StockRow }) {
  const t = useTranslations("Inventory");
  if (Number(row.quantity) <= 0) return <Badge tone="danger">{t("outOfStock")}</Badge>;
  if (row.isLow) return <Badge tone="danger">{t("low")}</Badge>;
  return <Badge tone="success">{t("inStockBadge")}</Badge>;
}

function StockGrid({
  rows,
  seesCost,
  onEdit,
}: {
  rows: StockRow[];
  seesCost: boolean;
  onEdit?: (row: StockRow) => void;
}) {
  const t = useTranslations("Inventory");
  const productsT = useTranslations("Products");
  const commonT = useTranslations("Common");
  const format = useFormatters();

  return (
    <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {rows.map((row) => {
        const subtitle = [row.size, row.shade].filter(Boolean).join(" · ");
        return (
          <li
            key={row.id}
            className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-background p-4"
          >
            <div className="space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate font-semibold">{row.name}</p>
                  {subtitle && <p className="truncate text-xs text-muted">{subtitle}</p>}
                </div>
                <StockBadge row={row} />
              </div>
            <p className="numeric text-2xl font-semibold">
              {format.number(row.quantity)}{" "}
              <span className="text-sm font-normal text-muted">{row.unit}</span>
            </p>
            {row.processingOrders > 0 && (
              <Badge tone="info">
                {t("processingOrders", {
                  count: row.processingOrders,
                  qty: format.number(row.processingQuantity),
                  unit: row.unit,
                })}
              </Badge>
            )}
            <dl className="grid grid-cols-2 gap-2 border-t border-border pt-2 text-xs">
              <div>
                <dt className="text-muted">{productsT("available")}</dt>
                <dd className="numeric font-medium">{format.number(row.available)}</dd>
              </div>
              <div>
                <dt className="text-muted">{t("minimum")}</dt>
                <dd className="numeric font-medium">{format.number(row.minStock)}</dd>
              </div>
              {seesCost && row.value !== undefined && (
                <div className="col-span-2">
                  <dt className="text-muted">{t("value")}</dt>
                  <dd className="numeric font-medium">{format.money(row.value)}</dd>
                </div>
              )}
            </dl>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href={`/inventory/${row.id}`}
              className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg border border-border bg-surface px-3 text-sm font-medium transition-colors hover:bg-surface-hover lg:min-h-9"
            >
              <Eye aria-hidden className="size-4 shrink-0" />
              {commonT("view")}
            </Link>
            {onEdit && (
              <Button
                variant="secondary"
                onClick={() => onEdit(row)}
                className="min-h-11 flex-1 lg:min-h-9"
              >
                <Pencil aria-hidden className="size-4 shrink-0" />
                {commonT("edit")}
              </Button>
            )}
          </div>
        </li>
        );
      })}
    </ul>
  );
}

function ViewToggle({
  view,
  onView,
}: {
  view: "table" | "grid";
  onView: (next: "table" | "grid") => void;
}) {
  const t = useTranslations("Inventory");
  const itemClass = (active: boolean) =>
    clsx(
      "inline-flex size-10 items-center justify-center rounded-md transition-colors lg:size-9",
      active ? "bg-primary text-on-primary" : "text-muted hover:text-text",
    );

  return (
    <div
      role="group"
      aria-label={t("viewMode")}
      className="inline-flex h-11 items-center rounded-lg border border-border bg-background p-0.5"
    >
      <button
        type="button"
        aria-pressed={view === "table"}
        aria-label={t("tableView")}
        title={t("tableView")}
        onClick={() => onView("table")}
        className={itemClass(view === "table")}
      >
        <List aria-hidden className="size-4" />
      </button>
      <button
        type="button"
        aria-pressed={view === "grid"}
        aria-label={t("gridView")}
        title={t("gridView")}
        onClick={() => onView("grid")}
        className={itemClass(view === "grid")}
      >
        <LayoutGrid aria-hidden className="size-4" />
      </button>
    </div>
  );
}

function StockActions({
  params,
  onSetStock,
}: {
  params: URLSearchParams;
  onSetStock?: () => void;
}) {
  const t = useTranslations("Inventory");
  const { permissions } = useSession();
  const exportPath = useStockExportPath(params);
  const [importing, setImporting] = useState(false);
  const mayImport = permissions.includes("inventory.approve") && permissions.includes("cost.view");

  return (
    <div className="flex w-full flex-col gap-2 sm:w-auto">
      <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:items-center xl:justify-end">
        {permissions.includes("inventory.export") && (
          <ExportButton path={exportPath} name="inventory" />
        )}
        {mayImport && (
          <Button variant="secondary" onClick={() => setImporting(true)}>
            <Upload aria-hidden className="size-4 shrink-0" />
            {t("importOpening")}
          </Button>
        )}
        {onSetStock && (
          <Button onClick={onSetStock}>
            <Plus aria-hidden className="size-4 shrink-0" />
            {t("setStock")}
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

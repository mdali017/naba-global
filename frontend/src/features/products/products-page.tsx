"use client";

import Decimal from "decimal.js";
import { useTranslations } from "next-intl";
import { useId, useMemo, useState } from "react";
import { ActiveBadge } from "@/components/shared/active-badge";
import { type Column, DataTable } from "@/components/shared/data-table";
import { FilterBar } from "@/components/shared/filter-bar";
import { FormDialogContext } from "@/components/shared/form-dialog";
import { ListActions } from "@/components/shared/list-actions";
import { ListPanel } from "@/components/shared/list-panel";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { DeleteRecordModal, RowActions } from "@/components/shared/row-actions";
import { StatCard } from "@/components/shared/stat-card";
import { StatusSortFilters } from "@/components/shared/status-sort-filters";
import { TwoLines } from "@/components/shared/two-lines";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FormActions, Modal } from "@/components/ui/modal";
import { SelectField } from "@/components/ui/select-field";
import { MasterFilter } from "@/features/masters/master-select";
import { trimAmount } from "@/lib/form";
import type { AmountText } from "@/lib/formatters";
import { useSession } from "@/lib/session-context";
import { useApiErrorText } from "@/lib/use-api-error-text";
import { useFormatters } from "@/lib/use-formatters";
import { useListParams } from "@/lib/use-list-params";
import { itemTypes, type Product, productsApi, useProductsSummary } from "./api";
import { ProductForm } from "./product-page";

const filters = ["search", "status", "type", "categoryId", "brandId"];

export function ProductsPage() {
  const t = useTranslations("Products");
  const typeT = useTranslations("ItemTypes");
  const navT = useTranslations("Nav");
  const listT = useTranslations("List");
  const tableT = useTranslations("Table");
  const usersT = useTranslations("Users");
  const format = useFormatters();
  const { permissions } = useSession();
  const editable = permissions.includes("products.create");
  const seesCost = permissions.includes("cost.view");
  const remove = productsApi.useRemove();
  const [params, change] = useListParams();
  const [viewing, setViewing] = useState<Product | null>(null);
  const [editing, setEditing] = useState<Product | null>(null);
  const [deleting, setDeleting] = useState<Product | null>(null);
  const isReadyProducts = params.get("type") === "FINISHED_GOOD";
  const activeFilters = isReadyProducts ? ["search", "status"] : filters;
  const products = productsApi.useList(params);
  const summary = useProductsSummary(params);
  const exportPath = productsApi.useExportPath(params);
  const offset = products.data ? (products.data.page - 1) * products.data.pageSize : 0;

  function openDelete(row: Product) {
    remove.reset();
    setDeleting(row);
  }

  function closeDelete() {
    remove.reset();
    setDeleting(null);
  }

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
    ...(isReadyProducts
      ? []
      : [{ key: "category", header: t("category"), cell: (row: Product) => row.category?.name ?? "–" }]),
    ...(seesCost
      ? [
          {
            key: "cost",
            header: t("costPrice"),
            align: "end" as const,
            cell: (row: Product) => {
              if (row.defaultCost === undefined) return "–";
              const cost = new Decimal(row.defaultCost);
              const qty = new Decimal(row.stock.quantity);
              const showTotal = cost.gt(0) && qty.gt(0);
              return (
                <span className="inline-flex flex-col items-end">
                  <span>{format.money(row.defaultCost)}</span>
                  {showTotal && (
                    <span className="text-[11px] leading-tight text-muted">
                      {t("costTotal", {
                        amount: format.money(
                          cost.times(qty).toDecimalPlaces(2).toFixed(2) as AmountText,
                        ),
                      })}
                    </span>
                  )}
                </span>
              );
            },
          },
        ]
      : []),
    {
      key: "price",
      header: t("dealerPrice"),
      align: "end",
      cell: (row) => format.money(row.dealerPrice),
    },
    {
      key: "mrp",
      header: t("mrpShort"),
      align: "end",
      cell: (row) => format.money(row.mrp),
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
      cell: (row) => (
        <RowActions
          name={row.name}
          onView={() => setViewing(row)}
          onEdit={editable ? () => setEditing(row) : undefined}
          onDelete={editable ? () => openDelete(row) : undefined}
        />
      ),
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
      {summary.data && (() => {
        const s = summary.data;
        const cards = [
          {
            label: t("stats.totalProducts"),
            value: format.number(s.totalProducts),
            note: t("stats.activeInactive", {
              active: format.number(s.activeCount),
              inactive: format.number(s.inactiveCount),
            }),
          },
          {
            label: t("stats.inStock"),
            value: format.number(s.inStockCount),
            note: t("stats.outOfStock", { count: format.number(s.outOfStockCount) }),
          },
          s.totalCostValue !== undefined
            ? {
                label: t("stats.totalCostValue"),
                value: format.money(s.totalCostValue),
                note: t("stats.costBasis"),
              }
            : {
                label: t("stats.lowStock"),
                value: format.number(s.lowStockCount),
                note: t("stats.belowMin"),
              },
          {
            label: t("stats.dealerValue"),
            value: format.money(s.dealerStockValue),
            note:
              s.expectedProfit !== undefined
                ? t("stats.expectedProfit", { amount: format.money(s.expectedProfit) })
                : t("stats.dealerBasis"),
          },
        ];
        const longest = Math.max(...cards.map((card) => card.value.length));
        return (
          <div className="mb-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
            {cards.map((card) => (
              <StatCard key={card.label} {...card} oneLineFor={longest} />
            ))}
          </div>
        );
      })()}
      <ListPanel
        label={navT("products")}
        query={products}
        onPage={(page) => change({ page: String(page) })}
        filtered={activeFilters.some((name) => params.has(name))}
        onClear={() => change(Object.fromEntries(activeFilters.map((name) => [name, ""])))}
        filters={
          <FilterBar
            search={params.get("search") ?? ""}
            searchHint={t("searchHint")}
            onSearch={(search) => change({ search })}
          >
            {!isReadyProducts && (
              <>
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
              </>
            )}
            <StatusSortFilters
              params={params}
              change={change}
              sorts={[
                { value: "createdAt:desc", label: usersT("sort.createdAt:desc") },
                { value: "name:asc", label: usersT("sort.name:asc") },
                { value: "name:desc", label: usersT("sort.name:desc") },
                { value: "sku:asc", label: t("sku") },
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

      {viewing && (
        <ProductViewModal
          product={viewing}
          editable={editable}
          onClose={() => setViewing(null)}
          onEdit={(product) => {
            setViewing(null);
            setEditing(product);
          }}
        />
      )}

      {editing && (
        <ProductEditModal product={editing} onClose={() => setEditing(null)} />
      )}

      {deleting && (
        <DeleteRecordModal
          name={deleting.name}
          remove={remove}
          onClose={closeDelete}
          onConfirm={() => remove.mutate(deleting.id, { onSuccess: closeDelete })}
        />
      )}
    </>
  );
}

function ProductViewModal({
  product,
  editable,
  onClose,
  onEdit,
}: {
  product: Product;
  editable: boolean;
  onClose: () => void;
  onEdit: (product: Product) => void;
}) {
  const t = useTranslations("Products");
  const typeT = useTranslations("ItemTypes");
  const commonT = useTranslations("Common");
  const errorText = useApiErrorText();
  const format = useFormatters();
  const seesCost = useSession().permissions.includes("cost.view");
  const query = productsApi.useOne(product.id);
  const detail = query.data;
  const data = detail ?? product;

  const facts: [label: string, value: string | null | undefined | false][] = [
    [
      t("cost"),
      seesCost && data.defaultCost !== undefined && format.money(data.defaultCost),
    ],
    [t("dealerPrice"), format.money(data.dealerPrice)],
    [t("mrp"), format.money(data.mrp)],
    [t("sku"), data.sku],
    [t("type"), typeT(data.type)],
    [t("unit"), data.unit.name],
    [t("category"), data.category?.name],
    [t("brand"), data.brand?.name],
    [t("size"), data.size?.name],
    [t("shade"), data.shade?.name],
    [t("taxCode"), data.taxCode],
    [
      t("minStock"),
      Number(data.minStock) > 0 && `${format.number(data.minStock)} ${data.unit.name}`,
    ],
  ];

  const stockTiles = [
    [t("inStock"), `${format.number(data.stock.quantity)} ${data.unit.name}`],
    [t("reserved"), `${format.number(data.stock.reserved)} ${data.unit.name}`],
    [t("available"), `${format.number(data.stock.available)} ${data.unit.name}`],
  ] as const;

  return (
    <Modal title={data.name} onClose={onClose}>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
          <ActiveBadge active={data.isActive} />
          <span className="wrap-anywhere">{data.sku}</span>
          <span aria-hidden>·</span>
          <span>{typeT(data.type)}</span>
        </div>

        {data.imageId && (
          <div className="grid place-items-center rounded-lg border border-border bg-background p-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- private, needs the session */}
            <img
              src={`/api/v1/products/${data.id}/image?v=${data.imageId}`}
              alt={data.name}
              className="max-h-44 max-w-full object-contain"
            />
          </div>
        )}

        <div className="grid grid-cols-1 gap-2 min-[22.5rem]:grid-cols-3">
          {stockTiles.map(([label, value]) => (
            <div key={label} className="min-w-0 rounded-lg border border-border bg-background p-3">
              <p className="text-xs text-muted">{label}</p>
              <p className="numeric mt-0.5 text-sm font-semibold wrap-anywhere">{value}</p>
            </div>
          ))}
        </div>

        <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm min-[22.5rem]:grid-cols-2">
          {facts
            .filter(([, value]) => Boolean(value))
            .map(([label, value]) => (
              <div key={label} className="min-w-0">
                <dt className="text-muted">{label}</dt>
                <dd className="mt-0.5 font-medium wrap-anywhere">{value}</dd>
              </div>
            ))}
        </dl>

        {detail && detail.listPrices.length > 0 && (
          <div className="border-t border-border pt-4">
            <h3 className="mb-2 text-sm font-semibold">{t("listPrices")}</h3>
            <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm min-[22.5rem]:grid-cols-2">
              {detail.listPrices.map((row) => (
                <div key={row.listId} className="min-w-0">
                  <dt className="text-muted">{row.list.name}</dt>
                  <dd className="numeric mt-0.5 font-medium">{format.money(row.price)}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}

        {detail && detail.units.length > 0 && (
          <div className="border-t border-border pt-4">
            <h3 className="mb-2 text-sm font-semibold">{t("otherUnits")}</h3>
            <ul className="space-y-1 text-sm">
              {detail.units.map((row) => (
                <li key={row.unitId} className="flex items-center justify-between gap-2">
                  <span>{row.unit.name}</span>
                  <span className="numeric text-muted">
                    {trimAmount(row.factor)} {detail.unit.name}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {query.error && <Alert>{errorText(query.error)}</Alert>}

        <FormActions>
          <Button variant="secondary" onClick={onClose}>
            {commonT("close")}
          </Button>
          {editable && (
            <Button onClick={() => onEdit(data)}>{commonT("edit")}</Button>
          )}
        </FormActions>
      </div>
    </Modal>
  );
}

function ProductEditModal({ product, onClose }: { product: Product; onClose: () => void }) {
  const titleId = useId();
  const query = productsApi.useOne(product.id);
  const dialog = useMemo(() => ({ titleId, close: onClose }), [titleId, onClose]);

  return (
    <Modal title={product.name} size="xl" onClose={onClose}>
      <FormDialogContext value={dialog}>
        <QueryState query={query}>
          {(detail) => <ProductForm key={detail.id} product={detail} />}
        </QueryState>
      </FormDialogContext>
    </Modal>
  );
}

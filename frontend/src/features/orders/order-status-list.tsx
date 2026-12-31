"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { type Column, DataTable } from "@/components/shared/data-table";
import { ActionBar } from "@/components/shared/document-actions";
import { ExportButton } from "@/components/shared/export-button";
import { FilterBar } from "@/components/shared/filter-bar";
import { ListPanel } from "@/components/shared/list-panel";
import { PageHeader } from "@/components/shared/page-header";
import { RowActions } from "@/components/shared/row-actions";
import { TwoLines } from "@/components/shared/two-lines";
import { SelectField } from "@/components/ui/select-field";
import { TextField } from "@/components/ui/text-field";
import { DealerFilter } from "@/features/dealers/dealer-select";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import { useListParams } from "@/lib/use-list-params";
import { type Order, ordersApi } from "./api";
import { ViewOrderModal } from "./order-modals";
import { OrderStatusBadge } from "./order-status-badge";

/** Shows orders locked to a single simple status (Complete on Deliveries, Cancel on Sales returns). */
export function FilteredOrdersPage({
  title,
  fixedStatus,
  exportName,
}: {
  title: string;
  fixedStatus: "COMPLETE" | "CANCELLED";
  exportName: string;
}) {
  const t = useTranslations("Orders");
  const documentT = useTranslations("Documents");
  const salesT = useTranslations("Sales");
  const listT = useTranslations("List");
  const tableT = useTranslations("Table");
  const usersT = useTranslations("Users");
  const format = useFormatters();
  const { permissions } = useSession();
  const [params, change] = useListParams();
  const [viewId, setViewId] = useState<string | null>(null);

  const scopedParams = new URLSearchParams(params);
  scopedParams.set("status", fixedStatus);
  const query = ordersApi.useList(scopedParams);
  const exportPath = ordersApi.useExportPath(scopedParams);
  const offset = query.data ? (query.data.page - 1) * query.data.pageSize : 0;
  const filterNames = ["search", "dealerId", "from", "to"];

  const columns: Column<Order>[] = [
    {
      key: "serial",
      header: tableT("serial"),
      nowrap: true,
      cell: (_, index) => format.number(offset + index + 1),
    },
    {
      key: "number",
      header: documentT("number"),
      cell: (row) => <TwoLines first={row.number} second={row.dealer.name} />,
    },
    { key: "date", header: documentT("date"), nowrap: true, cell: (row) => format.date(row.date) },
    {
      key: "delivery",
      header: t("deliveryDate"),
      nowrap: true,
      cell: (row) => (row.deliveryDate ? format.date(row.deliveryDate) : "–"),
    },
    {
      key: "status",
      header: usersT("status"),
      cell: (row) => <OrderStatusBadge status={row.displayStatus} />,
    },
    {
      key: "total",
      header: documentT("total"),
      align: "end",
      cell: (row) => format.money(row.total),
    },
    {
      key: "actions",
      header: usersT("actions"),
      align: "end",
      cell: (row) => <RowActions name={row.number} onView={() => setViewId(row.id)} />,
    },
  ];

  return (
    <>
      <PageHeader
        title={title}
        actions={
          <ActionBar>
            {permissions.includes("orders.export") && (
              <ExportButton path={exportPath} name={exportName} />
            )}
          </ActionBar>
        }
      />
      <ListPanel
        label={title}
        query={query}
        onPage={(page) => change({ page: String(page) })}
        filtered={filterNames.some((name) => params.has(name))}
        onClear={() => change(Object.fromEntries(filterNames.map((name) => [name, ""])))}
        filters={
          <FilterBar
            search={params.get("search") ?? ""}
            searchHint={salesT("searchHint")}
            onSearch={(search) => change({ search })}
          >
            <DealerFilter
              value={params.get("dealerId") ?? ""}
              onChange={(dealerId) => change({ dealerId })}
            />
            <TextField
              label={listT("from")}
              type="date"
              value={params.get("from") ?? ""}
              max={params.get("to") ?? undefined}
              onChange={(event) => change({ from: event.target.value })}
            />
            <TextField
              label={listT("to")}
              type="date"
              value={params.get("to") ?? ""}
              min={params.get("from") ?? undefined}
              onChange={(event) => change({ to: event.target.value })}
            />
            <SelectField
              label={listT("sortBy")}
              value={params.get("order") ?? "desc"}
              onChange={(event) => change({ order: event.target.value })}
              options={[
                { value: "desc", label: usersT("sort.createdAt:desc") },
                { value: "asc", label: usersT("sort.createdAt:asc") },
              ]}
            />
          </FilterBar>
        }
      >
        {(rows) => (
          <DataTable caption={title} columns={columns} rows={rows} rowKey={(row) => row.id} />
        )}
      </ListPanel>
      {viewId && <ViewOrderModal id={viewId} onClose={() => setViewId(null)} />}
    </>
  );
}

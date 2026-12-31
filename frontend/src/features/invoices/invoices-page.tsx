"use client";

import { useTranslations } from "next-intl";
import { type Column, DataTable } from "@/components/shared/data-table";
import { DocumentStatusBadge } from "@/components/shared/document-status-badge";
import { ExportButton } from "@/components/shared/export-button";
import { FilterBar } from "@/components/shared/filter-bar";
import { ListPanel } from "@/components/shared/list-panel";
import { RowActions } from "@/components/shared/row-actions";
import { PageHeader } from "@/components/shared/page-header";
import { TwoLines } from "@/components/shared/two-lines";
import { SelectField } from "@/components/ui/select-field";
import { TextField } from "@/components/ui/text-field";
import { DealerFilter } from "@/features/dealers/dealer-select";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import { useListParams } from "@/lib/use-list-params";
import { type Invoice, invoicesApi, invoiceStates, stateBadges } from "./api";

const filterNames = ["search", "state", "dealerId", "from", "to"];
const sorts = ["date:desc", "date:asc", "dueDate:asc", "total:desc"] as const;

export function InvoicesPage() {
  const t = useTranslations("Invoices");
  const documentT = useTranslations("Documents");
  const salesT = useTranslations("Sales");
  const statusT = useTranslations("DocumentStatus");
  const listT = useTranslations("List");
  const tableT = useTranslations("Table");
  const navT = useTranslations("Nav");
  const usersT = useTranslations("Users");
  const format = useFormatters();
  const { permissions } = useSession();
  const [params, change] = useListParams();
  const invoices = invoicesApi.useList(params);
  const offset = invoices.data ? (invoices.data.page - 1) * invoices.data.pageSize : 0;
  const exportPath = invoicesApi.useExportPath(params);

  const columns: Column<Invoice>[] = [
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
    { key: "due", header: t("dueDate"), nowrap: true, cell: (row) => format.date(row.dueDate) },
    {
      key: "state",
      header: usersT("status"),
      cell: (row) => <DocumentStatusBadge status={stateBadges[row.state]} />,
    },
    {
      key: "total",
      header: documentT("total"),
      align: "end",
      cell: (row) => format.money(row.total),
    },
    { key: "open", header: t("open"), align: "end", cell: (row) => format.money(row.open) },
    {
      key: "actions",
      header: usersT("actions"),
      align: "end",
      cell: (row) => <RowActions name={row.number} viewHref={`/invoices/${row.id}`} />,
    },
  ];

  return (
    <>
      <PageHeader
        title={navT("invoices")}
        actions={
          permissions.includes("invoices.export") && (
            <ExportButton path={exportPath} name="invoices" />
          )
        }
      />
      <ListPanel
        label={navT("invoices")}
        query={invoices}
        onPage={(page) => change({ page: String(page) })}
        filtered={filterNames.some((name) => params.has(name))}
        onClear={() => change(Object.fromEntries(filterNames.map((name) => [name, ""])))}
        filters={
          <FilterBar
            search={params.get("search") ?? ""}
            searchHint={salesT("searchHint")}
            onSearch={(search) => change({ search })}
          >
            <SelectField
              label={usersT("status")}
              value={params.get("state") ?? ""}
              onChange={(event) => change({ state: event.target.value })}
              options={[
                { value: "", label: listT("all") },
                ...invoiceStates.map((state) => ({
                  value: state,
                  label: statusT(stateBadges[state]),
                })),
              ]}
            />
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
              value={`${params.get("sort") ?? "date"}:${params.get("order") ?? "desc"}`}
              onChange={(event) => {
                const [sort = "", order = ""] = event.target.value.split(":");
                change({ sort, order });
              }}
              options={sorts.map((sort) => ({ value: sort, label: t(`sort.${sort}`) }))}
            />
          </FilterBar>
        }
      >
        {(rows) => (
          <DataTable
            caption={navT("invoices")}
            columns={columns}
            rows={rows}
            rowKey={(row) => row.id}
          />
        )}
      </ListPanel>
    </>
  );
}

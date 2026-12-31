"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { type Column, DataTable } from "@/components/shared/data-table";
import {
  type DocumentStatus,
  DocumentStatusBadge,
} from "@/components/shared/document-status-badge";
import { ExportButton } from "@/components/shared/export-button";
import { FilterBar } from "@/components/shared/filter-bar";
import { ListPanel } from "@/components/shared/list-panel";
import { OpenLink } from "@/components/shared/open-link";
import { PageHeader } from "@/components/shared/page-header";
import { PdfPreviewModal } from "@/components/shared/pdf-preview-modal";
import { RowActions } from "@/components/shared/row-actions";
import { TwoLines } from "@/components/shared/two-lines";
import { Badge, type Tone } from "@/components/ui/badge";
import { SelectField } from "@/components/ui/select-field";
import { TextField } from "@/components/ui/text-field";
import { DealerFilter } from "@/features/dealers/dealer-select";
import type { OrderDisplayStatus } from "@/features/orders/api";
import { OrderStatusBadge } from "@/features/orders/order-status-badge";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import { useListParams } from "@/lib/use-list-params";
import {
  type InvoiceKind,
  invoiceKinds,
  type InvoiceState,
  invoicesApi,
  stateBadges,
  type UnifiedInvoice,
  useAllInvoices,
} from "./api";

const filterNames = ["search", "kind", "dealerId", "from", "to"];
const sorts = ["date:desc", "date:asc", "total:desc"] as const;
const kindTones: Record<InvoiceKind, Tone> = {
  ORDER: "info",
  PAYMENT: "success",
  TAX: "neutral",
};

export function InvoicesPage() {
  const t = useTranslations("Invoices");
  const documentT = useTranslations("Documents");
  const salesT = useTranslations("Sales");
  const listT = useTranslations("List");
  const tableT = useTranslations("Table");
  const navT = useTranslations("Nav");
  const usersT = useTranslations("Users");
  const format = useFormatters();
  const { permissions } = useSession();
  const [params, change] = useListParams();
  const [preview, setPreview] = useState<UnifiedInvoice | null>(null);
  const invoices = useAllInvoices(params);
  const offset = invoices.data ? (invoices.data.page - 1) * invoices.data.pageSize : 0;
  const exportPath = invoicesApi.useExportPath(params);

  const columns: Column<UnifiedInvoice>[] = [
    {
      key: "serial",
      header: tableT("serial"),
      nowrap: true,
      cell: (_, index) => format.number(offset + index + 1),
    },
    {
      key: "number",
      header: documentT("number"),
      cell: (row) => (
        <TwoLines
          first={row.number}
          second={row.reference ? `${row.dealer.name} · ${row.reference}` : row.dealer.name}
        />
      ),
    },
    {
      key: "kind",
      header: t("type"),
      cell: (row) => <Badge tone={kindTones[row.kind]}>{t(`types.${row.kind}`)}</Badge>,
    },
    { key: "date", header: documentT("date"), nowrap: true, cell: (row) => format.date(row.date) },
    {
      key: "status",
      header: usersT("status"),
      cell: (row) => {
        if (row.kind === "ORDER") {
          return <OrderStatusBadge status={row.status as OrderDisplayStatus} />;
        }
        if (row.kind === "TAX") {
          return <DocumentStatusBadge status={stateBadges[row.status as InvoiceState]} />;
        }
        return <DocumentStatusBadge status={row.status as DocumentStatus} />;
      },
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
      cell: (row) => (
        <RowActions
          name={row.number}
          onView={() => setPreview(row)}
          extra={<OpenLink href={row.openHref} name={row.number} />}
        />
      ),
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
              label={t("type")}
              value={params.get("kind") ?? ""}
              onChange={(event) => change({ kind: event.target.value })}
              options={[
                { value: "", label: listT("all") },
                ...invoiceKinds.map((kind) => ({
                  value: kind,
                  label: t(`types.${kind}`),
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
      {preview && (
        <PdfPreviewModal
          title={`${t(`types.${preview.kind}`)} — ${preview.number}`}
          path={preview.pdfPath}
          fileName={`${preview.number}.pdf`}
          onClose={() => setPreview(null)}
        />
      )}
    </>
  );
}

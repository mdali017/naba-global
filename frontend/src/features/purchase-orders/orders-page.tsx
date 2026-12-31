"use client";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import type { Column } from "@/components/shared/data-table";
import { ActionBar } from "@/components/shared/document-actions";
import { DocumentList } from "@/components/shared/document-list";
import { DocumentStatusBadge } from "@/components/shared/document-status-badge";
import { ExportButton } from "@/components/shared/export-button";
import { PageHeader } from "@/components/shared/page-header";
import { TwoLines } from "@/components/shared/two-lines";
import { ButtonLink } from "@/components/ui/button";
import { SupplierFilter } from "@/features/suppliers/supplier-select";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import { useListParams } from "@/lib/use-list-params";
import { type PurchaseOrder, purchaseOrdersApi } from "./api";

const statuses = [
  "DRAFT",
  "PENDING",
  "APPROVED",
  "PARTLY_RECEIVED",
  "RECEIVED",
  "CLOSED",
  "CANCELLED",
] as const;

export function OrdersPage() {
  const t = useTranslations("PurchaseOrders");
  const documentT = useTranslations("Documents");
  const navT = useTranslations("Nav");
  const usersT = useTranslations("Users");
  const format = useFormatters();
  const { permissions } = useSession();
  const list = useListParams();
  const [params, change] = list;
  const exportPath = purchaseOrdersApi.useExportPath(params);

  const columns: Column<PurchaseOrder>[] = [
    {
      key: "number",
      header: documentT("number"),
      cell: (row) => <TwoLines first={row.number} second={row.supplier.name} />,
    },
    { key: "date", header: documentT("date"), nowrap: true, cell: (row) => format.date(row.date) },
    {
      key: "expected",
      header: t("expectedDate"),
      nowrap: true,
      cell: (row) => (row.expectedDate ? format.date(row.expectedDate) : "–"),
    },
    {
      key: "status",
      header: usersT("status"),
      cell: (row) => <DocumentStatusBadge status={row.status} />,
    },
  ];
  if (permissions.includes("cost.view")) {
    columns.push({
      key: "total",
      header: documentT("total"),
      align: "end",
      cell: (row) => row.total && format.money(row.total),
    });
  }

  return (
    <>
      <PageHeader
        title={navT("purchaseOrders")}
        actions={
          <ActionBar>
            {permissions.includes("purchaseOrders.export") && (
              <ExportButton path={exportPath} name="purchase-orders" />
            )}
            {permissions.includes("purchaseOrders.create") && (
              <ButtonLink href="/purchase-orders/new">
                <Plus aria-hidden className="size-4" />
                {t("add")}
              </ButtonLink>
            )}
          </ActionBar>
        }
      />
      <DocumentList
        label={navT("purchaseOrders")}
        searchHint={documentT("searchHint")}
        query={purchaseOrdersApi.useList(params)}
        list={list}
        statuses={statuses}
        columns={columns}
        hrefOf={(row) => `/purchase-orders/${row.id}`}
        editHrefOf={(row) =>
          row.status === "DRAFT" && permissions.includes("purchaseOrders.create")
            ? `/purchase-orders/${row.id}/edit`
            : null
        }
        filterNames={["supplierId"]}
        filters={
          <SupplierFilter
            value={params.get("supplierId") ?? ""}
            onChange={(supplierId) => change({ supplierId })}
          />
        }
      />
    </>
  );
}

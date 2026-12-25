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
import { SelectField } from "@/components/ui/select-field";
import { DealerFilter } from "@/features/dealers/dealer-select";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import { useListParams } from "@/lib/use-list-params";
import { type Order, ordersApi, orderStatuses } from "./api";

export function OrdersPage() {
  const t = useTranslations("Orders");
  const documentT = useTranslations("Documents");
  const salesT = useTranslations("Sales");
  const navT = useTranslations("Nav");
  const listT = useTranslations("List");
  const usersT = useTranslations("Users");
  const format = useFormatters();
  const { permissions } = useSession();
  const list = useListParams();
  const [params, change] = list;
  const exportPath = ordersApi.useExportPath(params);

  const columns: Column<Order>[] = [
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
      cell: (row) => <DocumentStatusBadge status={row.status} />,
    },
    {
      key: "total",
      header: documentT("total"),
      align: "end",
      cell: (row) => format.money(row.total),
    },
  ];

  return (
    <>
      <PageHeader
        title={navT("orders")}
        actions={
          <ActionBar>
            {permissions.includes("orders.export") && (
              <ExportButton path={exportPath} name="orders" />
            )}
            {permissions.includes("orders.create") && (
              <ButtonLink href="/orders/new">
                <Plus aria-hidden className="size-4" />
                {t("add")}
              </ButtonLink>
            )}
          </ActionBar>
        }
      />
      <DocumentList
        label={navT("orders")}
        searchHint={salesT("searchHint")}
        query={ordersApi.useList(params)}
        list={list}
        statuses={orderStatuses}
        columns={columns}
        hrefOf={(row) => `/orders/${row.id}`}
        filterNames={["dealerId", "open"]}
        filters={
          <>
            <SelectField
              label={navT("deliveries")}
              value={params.get("open") ?? ""}
              onChange={(event) => change({ open: event.target.value })}
              options={[
                { value: "", label: listT("all") },
                { value: "true", label: t("toDeliver") },
              ]}
            />
            <DealerFilter
              value={params.get("dealerId") ?? ""}
              onChange={(dealerId) => change({ dealerId })}
            />
          </>
        }
      />
    </>
  );
}

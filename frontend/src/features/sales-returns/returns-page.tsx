"use client";

import { useTranslations } from "next-intl";
import { DocumentList } from "@/components/shared/document-list";
import { DocumentStatusBadge } from "@/components/shared/document-status-badge";
import { PageHeader } from "@/components/shared/page-header";
import { TwoLines } from "@/components/shared/two-lines";
import { DealerFilter } from "@/features/dealers/dealer-select";
import { FilteredOrdersPage } from "@/features/orders/order-status-list";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import { useListParams } from "@/lib/use-list-params";
import { salesReturnsApi } from "./api";

export function ReturnsPage() {
  const navT = useTranslations("Nav");
  const { permissions } = useSession();

  if (permissions.includes("orders.view")) {
    return (
      <FilteredOrdersPage
        title={navT("returns")}
        fixedStatus="CANCELLED"
        exportName="cancelled-orders"
      />
    );
  }
  return <SalesReturnsList />;
}

function SalesReturnsList() {
  const t = useTranslations("SalesReturns");
  const documentT = useTranslations("Documents");
  const invoicesT = useTranslations("Invoices");
  const salesT = useTranslations("Sales");
  const navT = useTranslations("Nav");
  const usersT = useTranslations("Users");
  const format = useFormatters();
  const { permissions } = useSession();
  const list = useListParams();
  const [params, change] = list;

  return (
    <>
      <PageHeader title={navT("returns")} />
      <p className="mb-4 max-w-2xl text-sm text-muted">{t("hint")}</p>
      <DocumentList
        label={navT("returns")}
        searchHint={salesT("searchHint")}
        query={salesReturnsApi.useList(params)}
        list={list}
        statuses={["DRAFT", "PENDING", "POSTED", "REVERSED", "CANCELLED"]}
        columns={[
          {
            key: "number",
            header: documentT("number"),
            cell: (row) => <TwoLines first={row.number} second={row.dealer.name} />,
          },
          { key: "invoice", header: invoicesT("invoice"), cell: (row) => row.invoice.number },
          {
            key: "date",
            header: documentT("date"),
            nowrap: true,
            cell: (row) => format.date(row.date),
          },
          { key: "reason", header: documentT("reason"), cell: (row) => row.reason },
          {
            key: "status",
            header: usersT("status"),
            cell: (row) => <DocumentStatusBadge status={row.status} />,
          },
          {
            key: "total",
            header: documentT("total"),
            align: "end",
            cell: (row) => (Number(row.total) > 0 ? format.money(row.total) : "–"),
          },
        ]}
        hrefOf={(row) => `/returns/${row.id}`}
        editHrefOf={(row) =>
          row.status === "DRAFT" && permissions.includes("returns.create")
            ? `/returns/${row.id}/edit`
            : null
        }
        filterNames={["dealerId"]}
        filters={
          <DealerFilter
            value={params.get("dealerId") ?? ""}
            onChange={(dealerId) => change({ dealerId })}
          />
        }
      />
    </>
  );
}

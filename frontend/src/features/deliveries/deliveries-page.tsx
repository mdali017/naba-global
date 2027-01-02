"use client";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { DocumentList } from "@/components/shared/document-list";
import { DocumentStatusBadge } from "@/components/shared/document-status-badge";
import { PageHeader } from "@/components/shared/page-header";
import { TwoLines } from "@/components/shared/two-lines";
import { ButtonLink } from "@/components/ui/button";
import { DealerFilter } from "@/features/dealers/dealer-select";
import { FilteredOrdersPage } from "@/features/orders/order-status-list";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import { useListParams } from "@/lib/use-list-params";
import { deliveriesApi } from "./api";

export function DeliveriesPage() {
  const navT = useTranslations("Nav");
  const { permissions } = useSession();

  if (permissions.includes("orders.view")) {
    return (
      <FilteredOrdersPage
        title={navT("completeOrders")}
        fixedStatus="COMPLETE"
        exportName="complete-orders"
      />
    );
  }
  return <DeliveryChallansList />;
}

function DeliveryChallansList() {
  const t = useTranslations("Deliveries");
  const documentT = useTranslations("Documents");
  const salesT = useTranslations("Sales");
  const navT = useTranslations("Nav");
  const usersT = useTranslations("Users");
  const format = useFormatters();
  const { permissions } = useSession();
  const list = useListParams();
  const [params, change] = list;

  return (
    <>
      <PageHeader
        title={navT("deliveries")}
        actions={
          permissions.includes("deliveries.create") && (
            <ButtonLink href="/deliveries/new" className="w-full sm:w-auto">
              <Plus aria-hidden className="size-4" />
              {t("add")}
            </ButtonLink>
          )
        }
      />
      <DocumentList
        label={navT("deliveries")}
        searchHint={salesT("searchHint")}
        query={deliveriesApi.useList(params)}
        list={list}
        statuses={["DRAFT", "POSTED", "CANCELLED"]}
        columns={[
          {
            key: "number",
            header: documentT("number"),
            cell: (row) => <TwoLines first={row.number} second={row.dealer.name} />,
          },
          { key: "order", header: t("order"), cell: (row) => row.order.number },
          {
            key: "date",
            header: documentT("date"),
            nowrap: true,
            cell: (row) => format.date(row.date),
          },
          {
            key: "vehicle",
            header: t("vehicle"),
            cell: (row) => <TwoLines first={row.vehicle ?? "–"} second={row.driver} />,
          },
          {
            key: "status",
            header: usersT("status"),
            cell: (row) => <DocumentStatusBadge status={row.status} />,
          },
        ]}
        hrefOf={(row) => `/deliveries/${row.id}`}
        editHrefOf={(row) =>
          row.status === "DRAFT" && permissions.includes("deliveries.create")
            ? `/deliveries/${row.id}/edit`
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

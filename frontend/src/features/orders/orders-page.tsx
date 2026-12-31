"use client";

import { Banknote, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import type { Column } from "@/components/shared/data-table";
import { ActionBar } from "@/components/shared/document-actions";
import { DocumentList } from "@/components/shared/document-list";
import { ExportButton } from "@/components/shared/export-button";
import { PageHeader } from "@/components/shared/page-header";
import { RowActions } from "@/components/shared/row-actions";
import { TwoLines } from "@/components/shared/two-lines";
import { Button } from "@/components/ui/button";
import { DealerFilter } from "@/features/dealers/dealer-select";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import { useListParams } from "@/lib/use-list-params";
import { type Order, ordersApi, orderSimpleStatuses } from "./api";
import { CreateOrderModal } from "./order-form";
import {
  CancelOrderModal,
  EditOrderModal,
  OrderPaymentModal,
  ViewOrderModal,
} from "./order-modals";
import { OrderStatusBadge } from "./order-status-badge";

type ActiveModal =
  | { kind: "view"; id: string }
  | { kind: "edit"; id: string }
  | { kind: "payment"; id: string }
  | { kind: "delete"; order: Order };

const cancellableStatuses = new Set(["DRAFT", "PENDING", "APPROVED"]);
const iconButtonClass =
  "inline-flex size-11 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-text transition-colors hover:bg-surface-hover disabled:opacity-60 lg:size-9";

export function OrdersPage() {
  const t = useTranslations("Orders");
  const documentT = useTranslations("Documents");
  const salesT = useTranslations("Sales");
  const navT = useTranslations("Nav");
  const usersT = useTranslations("Users");
  const simpleStatusT = useTranslations("Orders.simpleStatus");
  const format = useFormatters();
  const { permissions } = useSession();
  const list = useListParams();
  const [params, change] = list;
  const exportPath = ordersApi.useExportPath(params);
  const [createOpen, setCreateOpen] = useState(false);
  const [active, setActive] = useState<ActiveModal | null>(null);
  const mayCreate = permissions.includes("orders.create");
  const mayApprove = permissions.includes("orders.approve");
  const mayCollect = permissions.includes("payments.create");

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
      cell: (row) => <OrderStatusBadge status={row.displayStatus} />,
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
              <Button onClick={() => setCreateOpen(true)}>
                <Plus aria-hidden className="size-4" />
                {t("add")}
              </Button>
            )}
          </ActionBar>
        }
      />
      <DocumentList
        label={navT("orders")}
        searchHint={salesT("searchHint")}
        query={ordersApi.useList(params)}
        list={list}
        statuses={orderSimpleStatuses}
        statusLabel={(status) => simpleStatusT(status)}
        columns={columns}
        hrefOf={(row) => `/orders/${row.id}`}
        actionsOf={(row) => (
          <RowActions
            name={row.number}
            onView={() => setActive({ kind: "view", id: row.id })}
            onEdit={
              row.status === "DRAFT" && row.displayStatus !== "CANCELLED" && mayCreate
                ? () => setActive({ kind: "edit", id: row.id })
                : undefined
            }
            extra={
              mayCollect && row.displayStatus === "PROCESSING" ? (
                <button
                  type="button"
                  className={iconButtonClass}
                  aria-label={t("recordPaymentFor", { number: row.number })}
                  title={t("recordPayment")}
                  onClick={() => setActive({ kind: "payment", id: row.id })}
                >
                  <Banknote aria-hidden className="size-4" />
                </button>
              ) : undefined
            }
            onDelete={
              mayApprove &&
              cancellableStatuses.has(row.status) &&
              row.displayStatus !== "CANCELLED"
                ? () => setActive({ kind: "delete", order: row })
                : undefined
            }
          />
        )}
        filterNames={["dealerId", "open"]}
        filters={
          <DealerFilter
            value={params.get("dealerId") ?? ""}
            onChange={(dealerId) => change({ dealerId })}
          />
        }
      />
      {createOpen && <CreateOrderModal onClose={() => setCreateOpen(false)} />}
      {active?.kind === "view" && (
        <ViewOrderModal
          id={active.id}
          onClose={() => setActive(null)}
          onEdit={mayCreate ? (order) => setActive({ kind: "edit", id: order.id }) : undefined}
          onPayment={mayCollect ? (order) => setActive({ kind: "payment", id: order.id }) : undefined}
        />
      )}
      {active?.kind === "edit" && (
        <EditOrderModal id={active.id} onClose={() => setActive(null)} />
      )}
      {active?.kind === "payment" && (
        <OrderPaymentModal id={active.id} onClose={() => setActive(null)} />
      )}
      {active?.kind === "delete" && (
        <CancelOrderModal order={active.order} onClose={() => setActive(null)} />
      )}
    </>
  );
}

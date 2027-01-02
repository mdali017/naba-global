"use client";

import Decimal from "decimal.js";
import { Banknote, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import type { Column } from "@/components/shared/data-table";
import { ActionBar } from "@/components/shared/document-actions";
import { DocumentList } from "@/components/shared/document-list";
import { ExportButton } from "@/components/shared/export-button";
import { PageHeader } from "@/components/shared/page-header";
import { RowActions } from "@/components/shared/row-actions";
import { StatCard } from "@/components/shared/stat-card";
import { TwoLines } from "@/components/shared/two-lines";
import { Button } from "@/components/ui/button";
import { DealerFilter } from "@/features/dealers/dealer-select";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import { useListParams } from "@/lib/use-list-params";
import { type Order, ordersApi, orderSimpleStatuses, useOrdersSummary } from "./api";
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

function deliveryStateKey(status: Order["status"]): "PARTLY_DELIVERED" | "DELIVERED" | "CLOSED" | null {
  if (status === "DELIVERED") return "DELIVERED";
  if (status === "PARTLY_DELIVERED") return "PARTLY_DELIVERED";
  if (status === "CLOSED") return "CLOSED";
  return null;
}

export function OrdersPage() {
  const t = useTranslations("Orders");
  const documentT = useTranslations("Documents");
  const navT = useTranslations("Nav");
  const usersT = useTranslations("Users");
  const simpleStatusT = useTranslations("Orders.simpleStatus");
  const format = useFormatters();
  const { permissions } = useSession();
  const list = useListParams();
  const [params, change] = list;
  const exportPath = ordersApi.useExportPath(params);
  const summary = useOrdersSummary(params);
  const [createOpen, setCreateOpen] = useState(false);
  const [active, setActive] = useState<ActiveModal | null>(null);
  const mayCreate = permissions.includes("orders.create");
  const mayApprove = permissions.includes("orders.approve");
  const mayCollect = permissions.includes("payments.create");

  const columns: Column<Order>[] = [
    {
      key: "number",
      header: documentT("number"),
      nowrap: true,
      cell: (row) => <TwoLines first={row.number} second={row.dealer.name} />,
    },
    {
      key: "products",
      header: t("products"),
      cell: (row) => {
        if (row.lines.length === 0) return "–";
        const first = row.lines[0]!;
        const extra = row.lines.length - 1;
        const qtyText = `${format.number(first.quantity)} ${first.unit.name}`;
        const second =
          extra > 0 ? `${qtyText} · ${t("moreItems", { count: format.number(extra) })}` : qtyText;
        const tooltip = row.lines
          .map((line) => `${line.item.name} (${format.number(line.quantity)} ${line.unit.name})`)
          .join(", ");
        return (
          <div title={tooltip} className="max-w-60">
            <TwoLines first={first.item.name} second={second} />
          </div>
        );
      },
    },
    {
      key: "date",
      header: documentT("date"),
      nowrap: true,
      cell: (row) => (
        <TwoLines
          first={format.date(row.date)}
          second={
            row.deliveryDate ? t("deliverShort", { date: format.date(row.deliveryDate) }) : null
          }
        />
      ),
    },
    {
      key: "status",
      header: usersT("status"),
      nowrap: true,
      cell: (row) => {
        const deliveryKey = row.displayStatus === "CANCELLED" ? null : deliveryStateKey(row.status);
        return (
          <span className="inline-flex flex-col items-start gap-0.5">
            <OrderStatusBadge status={row.displayStatus} />
            {deliveryKey && (
              <span className="text-[11px] leading-tight text-muted">
                {t(`deliveryState.${deliveryKey}`)}
              </span>
            )}
          </span>
        );
      },
    },
    {
      key: "total",
      header: documentT("total"),
      align: "end",
      nowrap: true,
      cell: (row) => format.money(row.total),
    },
    {
      key: "paid",
      header: t("paidColumn"),
      align: "end",
      nowrap: true,
      cell: (row) => (
        <span
          className={
            row.displayStatus === "CANCELLED"
              ? "text-muted"
              : new Decimal(row.paidAmount).gt(0)
                ? "text-success"
                : undefined
          }
        >
          {format.money(row.paidAmount)}
        </span>
      ),
    },
    {
      key: "due",
      header: t("dueColumn"),
      align: "end",
      nowrap: true,
      cell: (row) => (
        <span
          className={
            row.displayStatus === "CANCELLED"
              ? "text-muted"
              : new Decimal(row.dueAmount).gt(0)
                ? "text-danger"
                : undefined
          }
        >
          {format.money(row.dueAmount)}
        </span>
      ),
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
      {summary.data && (() => {
        const s = summary.data;
        const activeCount = s.processingCount + s.completeCount;
        const cards = [
          {
            label: t("stats.totalOrders"),
            value: format.number(s.totalOrders),
            note:
              s.cancelledCount > 0
                ? t("stats.statusMixCancelled", {
                    processing: format.number(s.processingCount),
                    complete: format.number(s.completeCount),
                    cancelled: format.number(s.cancelledCount),
                  })
                : t("stats.statusMix", {
                    processing: format.number(s.processingCount),
                    complete: format.number(s.completeCount),
                  }),
          },
          {
            label: t("stats.orderAmount"),
            value: format.money(s.totalAmount),
            note: t("stats.activeOrdersCount", { count: format.number(activeCount) }),
          },
          {
            label: t("stats.totalPaid"),
            value: format.money(s.totalPaid),
            note:
              s.collectedPercent != null
                ? t("stats.collectedPct", { percent: format.number(s.collectedPercent) })
                : t("stats.noOrders"),
          },
          {
            label: t("stats.totalDue"),
            value: format.money(s.totalDue),
            note: t("stats.ordersWithDue", { count: format.number(s.dueOrderCount) }),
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
      <DocumentList
        label={navT("orders")}
        searchHint={t("searchHint")}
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

"use client";

import Decimal from "decimal.js";
import { Banknote } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { AttachmentsCard } from "@/components/shared/attachments-card";
import { type Column, DataTable } from "@/components/shared/data-table";
import { ActionBar, DocumentActions } from "@/components/shared/document-actions";
import { DocumentStatusBadge } from "@/components/shared/document-status-badge";
import { Facts } from "@/components/shared/facts";
import { OpenLink } from "@/components/shared/open-link";
import { PageHeader } from "@/components/shared/page-header";
import { PrintButton } from "@/components/shared/print-button";
import { QueryState } from "@/components/shared/query-state";
import { Totals } from "@/components/shared/totals";
import { TwoLines } from "@/components/shared/two-lines";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import {
  type OrderLine,
  type PurchaseOrderDetail,
  type PurchasePaymentStatus,
  purchaseOrdersApi,
} from "./api";
import { PayPurchaseModal } from "./purchase-modals";

const paymentTones: Record<PurchasePaymentStatus, "success" | "warning" | "danger" | "neutral"> = {
  PAID: "success",
  PARTIAL: "warning",
  DUE: "danger",
  CANCELLED: "neutral",
};

export function OrderPage({ id }: { id: string }) {
  const t = useTranslations("PurchaseOrders");
  const order = purchaseOrdersApi.useOne(id);
  const [paying, setPaying] = useState(false);
  return (
    <>
      <PageHeader
        title={order.data?.number ?? t("order")}
        meta={
          order.data &&
          (order.data.hasBill ? (
            <Badge tone={paymentTones[order.data.paymentStatus]}>
              {t(`paymentStatus.${order.data.paymentStatus}`)}
            </Badge>
          ) : (
            <DocumentStatusBadge status={order.data.status} />
          ))
        }
        actions={order.data && <Actions order={order.data} onPay={() => setPaying(true)} />}
      />
      <QueryState query={order}>{(data) => <Order order={data} />}</QueryState>
      {paying && order.data && (
        <PayPurchaseModal purchase={order.data} onClose={() => setPaying(false)} />
      )}
    </>
  );
}

function Actions({ order, onPay }: { order: PurchaseOrderDetail; onPay: () => void }) {
  const t = useTranslations("PurchaseOrders");
  const documentT = useTranslations("Documents");
  const commonT = useTranslations("Common");
  const { permissions } = useSession();
  const act = purchaseOrdersApi.useAct(order.id);
  const { id, number, status } = order;
  const may = (permission: string) => permissions.includes(permission);
  const isDraft = status === "DRAFT";
  const isPending = status === "PENDING";
  const isOpen = status === "APPROVED" || status === "PARTLY_RECEIVED";
  const mayApprove = may("purchaseOrders.approve");
  const canPay =
    may("supplierPayments.create") &&
    may("cost.view") &&
    order.hasBill &&
    order.paymentStatus !== "CANCELLED" &&
    order.dueAmount !== undefined &&
    new Decimal(order.dueAmount).gt(0);
  // The paper is for the supplier, who only hears of an order that was approved.
  const mayPrint = isOpen || status === "RECEIVED" || status === "CLOSED";

  return (
    <ActionBar>
      {canPay && (
        <Button onClick={onPay}>
          <Banknote aria-hidden className="size-4" />
          {t("recordPayment")}
        </Button>
      )}
      {mayPrint && (
        <PrintButton
          prints={[{ label: t("order"), path: `/purchase-orders/${id}/pdf`, name: number }]}
        />
      )}
      {isDraft && may("purchaseOrders.create") && may("cost.view") && (
        <ButtonLink variant="secondary" href={`/purchase-orders/${id}/edit`}>
          {commonT("edit")}
        </ButtonLink>
      )}
      <DocumentActions
        act={act}
        actions={[
          mayApprove &&
            (isDraft || isPending || status === "APPROVED") && {
              path: "cancel",
              label: t("cancel"),
              text: t("cancelText"),
              variant: "danger",
              needsReason: true,
            },
          mayApprove &&
            status === "PARTLY_RECEIVED" && {
              path: "close",
              label: t("close"),
              text: t("closeText"),
              variant: "secondary",
              needsReason: true,
            },
          mayApprove &&
            isPending && {
              path: "send-back",
              label: documentT("sendBack"),
              text: documentT("sendBackText"),
              variant: "secondary",
              needsReason: true,
            },
          mayApprove &&
            isPending && { path: "approve", label: documentT("approve"), text: t("approveText") },
          may("purchaseOrders.create") &&
            isDraft && { path: "submit", label: documentT("submit"), text: documentT("submitText") },
        ]}
      />
      {isOpen && may("goodsReceipts.create") && (
        <ButtonLink href={`/goods-receipts/new?order=${id}`}>{t("receive")}</ButtonLink>
      )}
    </ActionBar>
  );
}

function Order({ order }: { order: PurchaseOrderDetail }) {
  const t = useTranslations("PurchaseOrders");
  const documentT = useTranslations("Documents");
  const usersT = useTranslations("Users");
  const navT = useTranslations("Nav");
  const methodT = useTranslations("PaymentMethods");
  const format = useFormatters();
  const { permissions } = useSession();
  const { lines, receipts, status, total, payments = [] } = order;
  const isApproved = !["DRAFT", "PENDING"].includes(status);

  const columns: Column<OrderLine>[] = [
    {
      key: "item",
      header: documentT("item"),
      cell: ({ item }) => <TwoLines first={item.name} second={item.sku} />,
    },
    {
      key: "quantity",
      header: documentT("quantity"),
      align: "end",
      cell: (row) => `${format.number(row.quantity)} ${row.unit.name}`,
    },
  ];
  if (isApproved) {
    columns.push(
      {
        key: "received",
        header: t("received"),
        align: "end",
        cell: (row) => format.number(row.received),
      },
      {
        key: "remaining",
        header: t("remaining"),
        align: "end",
        cell: (row) => format.number(row.remaining),
      },
    );
  }
  if (total) {
    columns.push(
      {
        key: "price",
        header: t("unitPrice"),
        align: "end",
        cell: (row) => format.money(row.unitCost!),
      },
      {
        key: "discount",
        header: t("discount"),
        align: "end",
        cell: (row) => format.money(row.discount!),
      },
      { key: "tax", header: t("tax"), align: "end", cell: (row) => format.money(row.taxAmount!) },
      { key: "net", header: t("net"), align: "end", cell: (row) => format.money(row.netAmount!) },
    );
  }

  return (
    <div className="space-y-4">
      <Card title={documentT("details")}>
        <Facts
          items={[
            [documentT("supplier"), order.supplier.name],
            [documentT("date"), format.date(order.date)],
            [t("expectedDate"), order.expectedDate && format.date(order.expectedDate)],
            [documentT("note"), order.note],
          ]}
        />
      </Card>
      <Card title={documentT("items")}>
        <DataTable
          caption={documentT("items")}
          columns={columns}
          rows={lines}
          rowKey={(row) => row.id}
        />
        {total && (
          <div className="mt-4 ml-auto max-w-sm space-y-2 border-t border-border pt-4">
            <Totals
              rows={[
                [t("net"), format.money(order.netAmount!)],
                [t("tax"), format.money(order.taxAmount!)],
                [t("landedCost"), format.money(order.landedCost!)],
              ]}
              total={[documentT("total"), format.money(total)]}
            />
            {order.paidAmount && order.dueAmount && (
              <div className="space-y-1 border-t border-border pt-2 text-sm">
                <div className="flex justify-between gap-3">
                  <span className="text-muted">{t("alreadyPaid")}</span>
                  <span className="numeric font-medium text-success">
                    {format.money(order.paidAmount)}
                  </span>
                </div>
                <div className="flex justify-between gap-3 font-semibold">
                  <span>{t("dueColumn")}</span>
                  <span
                    className={
                      new Decimal(order.dueAmount).gt(0)
                        ? "numeric text-danger"
                        : "numeric text-success"
                    }
                  >
                    {format.money(order.dueAmount)}
                  </span>
                </div>
              </div>
            )}
          </div>
        )}
      </Card>
      {payments.length > 0 && (
        <Card title={t("payments")}>
          <DataTable
            caption={t("payments")}
            columns={[
              { key: "number", header: documentT("number"), cell: (row) => row.number },
              { key: "date", header: documentT("date"), cell: (row) => format.date(row.date) },
              {
                key: "method",
                header: t("paymentMethod"),
                cell: (row) => methodT(row.method),
              },
              { key: "account", header: t("reference"), cell: (row) => row.reference ?? row.account.name },
              {
                key: "amount",
                header: t("paidColumn"),
                align: "end",
                cell: (row) => format.money(row.amount),
              },
            ]}
            rows={payments}
            rowKey={(row) => row.id}
          />
        </Card>
      )}
      {receipts.length > 0 && (
        <Card title={navT("goodsReceipts")}>
          <DataTable
            caption={navT("goodsReceipts")}
            columns={[
              { key: "number", header: documentT("number"), cell: (row) => row.number },
              { key: "date", header: documentT("date"), cell: (row) => format.date(row.date) },
              {
                key: "status",
                header: usersT("status"),
                cell: (row) => <DocumentStatusBadge status={row.status} />,
              },
              {
                key: "actions",
                header: usersT("actions"),
                align: "end",
                cell: (row) => <OpenLink href={`/goods-receipts/${row.id}`} name={row.number} />,
              },
            ]}
            rows={receipts}
            rowKey={(row) => row.id}
          />
        </Card>
      )}
      <AttachmentsCard
        path={`/purchase-orders/${order.id}`}
        mayAdd={permissions.includes("purchaseOrders.create")}
        mayRemove={permissions.includes("purchaseOrders.create") && status === "DRAFT"}
      />
    </div>
  );
}

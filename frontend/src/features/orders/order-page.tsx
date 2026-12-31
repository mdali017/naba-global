"use client";

import { useTranslations } from "next-intl";
import { AttachmentsCard } from "@/components/shared/attachments-card";
import { type Column, DataTable } from "@/components/shared/data-table";
import { ActionBar, DocumentActions } from "@/components/shared/document-actions";
import { DocumentStatusBadge } from "@/components/shared/document-status-badge";
import { Facts } from "@/components/shared/facts";
import { OpenLink } from "@/components/shared/open-link";
import { PageHeader } from "@/components/shared/page-header";
import { PrintButton } from "@/components/shared/print-button";
import { QueryState } from "@/components/shared/query-state";
import { TwoLines } from "@/components/shared/two-lines";
import { Alert } from "@/components/ui/alert";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { TextField } from "@/components/ui/text-field";
import { textOf } from "@/lib/form";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import { type OrderDetail, type OrderLine, ordersApi } from "./api";
import { CreditCheck } from "./credit-check";
import { OrderTotals } from "./order-form";
import { OrderStatusBadge } from "./order-status-badge";

export function OrderPage({ id }: { id: string }) {
  const t = useTranslations("Orders");
  const order = ordersApi.useOne(id);
  return (
    <>
      <PageHeader
        title={order.data?.number ?? t("order")}
        meta={
          order.data &&
          (order.data.displayStatus !== "PROCESSING" || order.data.status === "DRAFT" ? (
            <OrderStatusBadge status={order.data.displayStatus} />
          ) : (
            <DocumentStatusBadge status={order.data.status} />
          ))
        }
        actions={order.data && <Actions order={order.data} />}
      />
      <QueryState query={order}>{(data) => <Order order={data} />}</QueryState>
    </>
  );
}

function Actions({ order }: { order: OrderDetail }) {
  const t = useTranslations("Orders");
  const documentT = useTranslations("Documents");
  const commonT = useTranslations("Common");
  const { permissions } = useSession();
  const act = ordersApi.useAct(order.id);
  const { id, status, credit } = order;
  const may = (permission: string) => permissions.includes(permission);
  const isDraft = status === "DRAFT";
  const isPending = status === "PENDING";
  const isOpen = status === "APPROVED" || status === "PARTLY_DELIVERED";
  const mayApprove = may("orders.approve");
  const isBlocked = (credit?.problems.length ?? 0) > 0;
  const prints = [
    { label: t("orderInvoice"), path: `/orders/${id}/pdf`, name: order.number },
    ...(may("payments.view")
      ? order.payments
          .filter((payment) => payment.status === "POSTED" || payment.status === "PENDING_CLEARANCE")
          .map((payment) => ({
            label: `${t("receiptLabel")} (${payment.number})`,
            path: `/payments/${payment.id}/pdf`,
            name: payment.number,
          }))
      : []),
  ];

  return (
    <ActionBar>
      <PrintButton prints={prints} />
      {isDraft && may("orders.create") && (
        <ButtonLink variant="secondary" href={`/orders/${id}/edit`}>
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
            status === "PARTLY_DELIVERED" && {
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
            isPending &&
            !isBlocked && { path: "approve", label: documentT("approve"), text: t("approveText") },
          mayApprove &&
            isPending &&
            isBlocked &&
            may("orders.override") && {
              path: "approve",
              label: t("override"),
              text: t("overrideText"),
              fields: (
                <TextField
                  label={t("overrideReason")}
                  name="overrideReason"
                  minLength={3}
                  maxLength={300}
                  autoComplete="off"
                  required
                />
              ),
              toBody: (form) => ({ overrideReason: textOf(form, "overrideReason") }),
            },
          may("orders.create") &&
            isDraft && { path: "submit", label: documentT("submit"), text: documentT("submitText") },
        ]}
      />
      {isOpen && may("deliveries.create") && (
        <ButtonLink href={`/deliveries/new?order=${id}`}>{t("deliver")}</ButtonLink>
      )}
    </ActionBar>
  );
}

function Order({ order }: { order: OrderDetail }) {
  const t = useTranslations("Orders");
  const documentT = useTranslations("Documents");
  const salesT = useTranslations("Sales");
  const creditT = useTranslations("Credit");
  const dealersT = useTranslations("Dealers");
  const usersT = useTranslations("Users");
  const navT = useTranslations("Nav");
  const methodT = useTranslations("PaymentMethods");
  const format = useFormatters();
  const { permissions } = useSession();
  const { lines, status, credit, deliveries, invoices, payments } = order;
  const isApproved = !["DRAFT", "PENDING"].includes(status);
  const withVat = lines.some((line) => Number(line.taxRate) > 0);
  const withDiscount = Number(order.discountAmount) > 0;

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
        key: "delivered",
        header: t("delivered"),
        align: "end",
        cell: (row) => format.number(row.delivered),
      },
      {
        key: "remaining",
        header: t("remaining"),
        align: "end",
        cell: (row) => format.number(row.remaining),
      },
    );
  }
  columns.push({
    key: "price",
    header: t("unitPrice"),
    align: "end",
    cell: (row) => (
      <TwoLines
        first={format.money(row.unitPrice)}
        second={
          row.unitPrice !== row.listPrice && t("listPrice", { price: format.money(row.listPrice) })
        }
      />
    ),
  });
  if (withDiscount) {
    columns.push({
      key: "discount",
      header: t("discount"),
      align: "end",
      cell: (row) => format.money(row.discountAmount),
    });
  }
  if (withVat) {
    columns.push({
      key: "tax",
      header: t("tax"),
      align: "end",
      cell: (row) => format.money(row.taxAmount),
    });
  }
  columns.push({
    key: "net",
    header: withVat ? t("net") : t("amount"),
    align: "end",
    cell: (row) => format.money(row.netAmount),
  });

  return (
    <div className="space-y-4">
      {status === "PENDING" && order.overDiscounted && <Alert>{t("overDiscounted")}</Alert>}
      <Card title={documentT("details")}>
        <Facts
          items={[
            [salesT("dealer"), `${order.dealer.name} (${order.dealer.code})`],
            [documentT("date"), format.date(order.date)],
            [t("deliveryDate"), order.deliveryDate && format.date(order.deliveryDate)],
            [dealersT("salesExecutive"), order.salesExecutive?.name],
            [t("paymentDays"), format.number(order.paymentDays)],
            [dealersT("deliveryAddress"), order.deliveryAddress],
            [t("overrideReason"), order.overrideReason],
            [documentT("note"), order.note],
          ]}
        />
      </Card>
      {credit && (
        <Card title={creditT("title")}>
          <CreditCheck credit={credit} />
        </Card>
      )}
      <Card title={documentT("items")}>
        <DataTable
          caption={documentT("items")}
          columns={columns}
          rows={lines}
          rowKey={(row) => row.id}
        />
        <div className="mt-4 ml-auto max-w-sm border-t border-border pt-4">
          <OrderTotals amounts={order} withVat={withVat} />
        </div>
      </Card>
      {deliveries.length > 0 && (
        <Card title={navT("deliveries")}>
          <DataTable
            caption={navT("deliveries")}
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
                cell: (row) => <OpenLink href={`/deliveries/${row.id}`} name={row.number} />,
              },
            ]}
            rows={deliveries}
            rowKey={(row) => row.id}
          />
        </Card>
      )}
      {invoices.length > 0 && (
        <Card title={navT("invoices")}>
          <DataTable
            caption={navT("invoices")}
            columns={[
              { key: "number", header: documentT("number"), cell: (row) => row.number },
              { key: "date", header: documentT("date"), cell: (row) => format.date(row.date) },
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
                cell: (row) => <OpenLink href={`/invoices/${row.id}`} name={row.number} />,
              },
            ]}
            rows={invoices}
            rowKey={(row) => row.id}
          />
        </Card>
      )}
      {payments.length > 0 && (
        <Card title={t("orderPayments")}>
          <DataTable
            caption={t("orderPayments")}
            columns={[
              { key: "number", header: documentT("number"), cell: (row) => row.number },
              { key: "date", header: documentT("date"), cell: (row) => format.date(row.date) },
              { key: "method", header: t("paymentSection"), cell: (row) => methodT(row.method) },
              {
                key: "amount",
                header: t("amount"),
                align: "end",
                cell: (row) => format.money(row.amount),
              },
              {
                key: "status",
                header: usersT("status"),
                cell: (row) => <DocumentStatusBadge status={row.status} />,
              },
              {
                key: "actions",
                header: usersT("actions"),
                align: "end",
                cell: (row) => <OpenLink href={`/payments/${row.id}`} name={row.number} />,
              },
            ]}
            rows={payments}
            rowKey={(row) => row.id}
          />
        </Card>
      )}
      <AttachmentsCard
        path={`/orders/${order.id}`}
        mayAdd={permissions.includes("orders.create")}
        mayRemove={permissions.includes("orders.create") && status === "DRAFT"}
      />
    </div>
  );
}

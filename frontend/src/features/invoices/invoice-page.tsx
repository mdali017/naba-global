"use client";

import { useTranslations } from "next-intl";
import { type Column, DataTable } from "@/components/shared/data-table";
import { ActionBar } from "@/components/shared/document-actions";
import { DocumentStatusBadge } from "@/components/shared/document-status-badge";
import { Facts } from "@/components/shared/facts";
import { OpenLink } from "@/components/shared/open-link";
import { PageHeader } from "@/components/shared/page-header";
import { PrintButton } from "@/components/shared/print-button";
import { QueryState } from "@/components/shared/query-state";
import { StatCard } from "@/components/shared/stat-card";
import { TextLink } from "@/components/shared/text-link";
import { TwoLines } from "@/components/shared/two-lines";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { OrderTotals } from "@/features/orders/order-form";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import { type InvoiceDetail, type InvoiceLine, invoicesApi, stateBadges } from "./api";

export function InvoicePage({ id }: { id: string }) {
  const t = useTranslations("Invoices");
  const { permissions } = useSession();
  const invoice = invoicesApi.useOne(id);
  const { data } = invoice;
  const mayReturn = data?.lines.some((line) => Number(line.returnable) > 0);

  return (
    <>
      <PageHeader
        title={data?.number ?? t("invoice")}
        meta={data && <DocumentStatusBadge status={stateBadges[data.state]} />}
        actions={
          data && (
            <ActionBar>
              <PrintButton
                prints={[
                  { label: t("invoice"), path: `/invoices/${id}/pdf`, name: data.number },
                  ...(data.hasMushak
                    ? [
                        {
                          label: t("mushak"),
                          path: `/invoices/${id}/mushak`,
                          name: `Mushak-6.3-${data.number}`,
                          onlyBangla: true,
                        },
                      ]
                    : []),
                ]}
              />
              {mayReturn && permissions.includes("returns.create") && (
                <ButtonLink variant="secondary" href={`/returns/new?invoice=${id}`}>
                  {t("takeBack")}
                </ButtonLink>
              )}
              {Number(data.open) > 0 && permissions.includes("payments.create") && (
                <ButtonLink href={`/payments/new?dealer=${data.dealer.id}&amount=${data.open}`}>
                  {t("receivePayment")}
                </ButtonLink>
              )}
            </ActionBar>
          )
        }
      />
      <QueryState query={invoice}>{(row) => <Invoice invoice={row} />}</QueryState>
    </>
  );
}

const sources = {
  PAYMENT: { path: "/payments", permission: "payments.view" },
  CREDIT_NOTE: { path: "/returns", permission: "returns.view" },
  COMMISSION: { path: "/pricing-rules/commissions", permission: "pricingRules.view" },
} as const;

function Invoice({ invoice }: { invoice: InvoiceDetail }) {
  const t = useTranslations("Invoices");
  const documentT = useTranslations("Documents");
  const ordersT = useTranslations("Orders");
  const salesT = useTranslations("Sales");
  const dealersT = useTranslations("Dealers");
  const creditT = useTranslations("CreditSources");
  const usersT = useTranslations("Users");
  const navT = useTranslations("Nav");
  const format = useFormatters();
  const { permissions } = useSession();
  const { lines, order, delivery, settlements, returns } = invoice;
  const withVat = lines.some((line) => Number(line.taxRate) > 0);
  const withReturns = lines.some((line) => Number(line.returned) > 0);
  const link = (permission: string, href: string, text: string) =>
    permissions.includes(permission) ? <TextLink href={href}>{text}</TextLink> : text;

  const columns: Column<InvoiceLine>[] = [
    {
      key: "item",
      header: documentT("item"),
      cell: (row) => <TwoLines first={row.name} second={row.sku} />,
    },
    {
      key: "quantity",
      header: documentT("quantity"),
      align: "end",
      cell: (row) => `${format.number(row.quantity)} ${row.unitName}`,
    },
  ];
  if (withReturns) {
    columns.push({
      key: "returned",
      header: t("returned"),
      align: "end",
      cell: (row) => format.number(row.returned),
    });
  }
  columns.push({
    key: "price",
    header: ordersT("unitPrice"),
    align: "end",
    cell: (row) => format.money(row.unitPrice),
  });
  if (Number(invoice.discountAmount) > 0) {
    columns.push({
      key: "discount",
      header: ordersT("discount"),
      align: "end",
      cell: (row) => format.money(row.discountAmount),
    });
  }
  if (withVat) {
    columns.push({
      key: "tax",
      header: ordersT("tax"),
      align: "end",
      cell: (row) => format.money(row.taxAmount),
    });
  }
  columns.push({
    key: "net",
    header: withVat ? ordersT("net") : ordersT("amount"),
    align: "end",
    cell: (row) => format.money(row.netAmount),
  });
  if (invoice.costAmount) {
    columns.push({
      key: "cost",
      header: t("cost"),
      align: "end",
      cell: (row) => format.money(row.costAmount!),
    });
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label={documentT("total")} value={format.money(invoice.total)} />
        <StatCard label={t("paid")} value={format.money(invoice.paid)} />
        <StatCard label={t("credited")} value={format.money(invoice.credited)} />
        <StatCard label={t("open")} value={format.money(invoice.open)} />
      </div>
      <Card title={documentT("details")}>
        <Facts
          items={[
            [salesT("dealer"), `${invoice.dealerName} (${invoice.dealer.code})`],
            [documentT("date"), format.date(invoice.date)],
            [t("dueDate"), format.date(invoice.dueDate)],
            [ordersT("order"), link("orders.view", `/orders/${order.id}`, order.number)],
            [
              t("delivery"),
              link("deliveries.view", `/deliveries/${delivery.id}`, delivery.number),
            ],
            [dealersT("billingAddress"), invoice.dealerAddress],
            [dealersT("deliveryAddress"), invoice.deliveryAddress],
            [dealersT("bin"), invoice.dealerBin],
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
        <div className="mt-4 ml-auto max-w-sm border-t border-border pt-4">
          <OrderTotals amounts={invoice} withVat={withVat} />
        </div>
      </Card>
      {settlements.length > 0 && (
        <Card title={t("settledBy")}>
          <DataTable
            caption={t("settledBy")}
            columns={[
              { key: "what", header: t("what"), cell: (row) => creditT(row.source) },
              {
                key: "number",
                header: documentT("number"),
                cell: ({ source, sourceId, number }) =>
                  source === "OPENING"
                    ? "–"
                    : link(
                        sources[source].permission,
                        `${sources[source].path}/${sourceId}`,
                        number ?? "–",
                      ),
              },
              { key: "date", header: documentT("date"), cell: (row) => format.date(row.date) },
              {
                key: "amount",
                header: t("amount"),
                align: "end",
                cell: (row) => format.money(row.amount),
              },
            ]}
            rows={settlements}
            rowKey={(row) => row.id}
          />
        </Card>
      )}
      {returns.length > 0 && (
        <Card title={navT("returns")}>
          <DataTable
            caption={navT("returns")}
            columns={[
              { key: "number", header: documentT("number"), cell: (row) => row.number },
              { key: "date", header: documentT("date"), cell: (row) => format.date(row.date) },
              {
                key: "status",
                header: usersT("status"),
                cell: (row) => <DocumentStatusBadge status={row.status} />,
              },
              {
                key: "total",
                header: documentT("total"),
                align: "end",
                cell: (row) => (row.status === "POSTED" ? format.money(row.total) : "–"),
              },
              {
                key: "actions",
                header: usersT("actions"),
                align: "end",
                cell: (row) => <OpenLink href={`/returns/${row.id}`} name={row.number} />,
              },
            ]}
            rows={returns}
            rowKey={(row) => row.id}
          />
        </Card>
      )}
    </div>
  );
}

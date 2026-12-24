"use client";

import { useTranslations } from "next-intl";
import { AttachmentsCard } from "@/components/shared/attachments-card";
import { DataTable } from "@/components/shared/data-table";
import { ActionBar, DocumentActions } from "@/components/shared/document-actions";
import { DocumentStatusBadge } from "@/components/shared/document-status-badge";
import { Facts } from "@/components/shared/facts";
import { PageHeader } from "@/components/shared/page-header";
import { PrintButton } from "@/components/shared/print-button";
import { QueryState } from "@/components/shared/query-state";
import { TextLink } from "@/components/shared/text-link";
import { TwoLines } from "@/components/shared/two-lines";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import { deliveriesApi, type DeliveryDetail } from "./api";

export function DeliveryPage({ id }: { id: string }) {
  const t = useTranslations("Deliveries");
  const documentT = useTranslations("Documents");
  const commonT = useTranslations("Common");
  const { permissions } = useSession();
  const delivery = deliveriesApi.useOne(id);
  const act = deliveriesApi.useAct(id);
  const mayCreate = permissions.includes("deliveries.create");
  const { status, number } = delivery.data ?? {};

  return (
    <>
      <PageHeader
        title={number ?? t("delivery")}
        meta={status && <DocumentStatusBadge status={status} />}
        actions={
          status && (
            <ActionBar>
              {status === "DRAFT" && mayCreate && (
                <ButtonLink variant="secondary" href={`/deliveries/${id}/edit`}>
                  {commonT("edit")}
                </ButtonLink>
              )}
              {status !== "CANCELLED" && (
                <PrintButton
                  prints={[{ label: t("delivery"), path: `/deliveries/${id}/pdf`, name: number! }]}
                />
              )}
              <DocumentActions
                act={act}
                actions={[
                  status === "DRAFT" &&
                    mayCreate && {
                      path: "cancel",
                      label: documentT("cancelDraft"),
                      text: documentT("cancelDraftText"),
                      variant: "danger",
                    },
                  status === "DRAFT" &&
                    permissions.includes("deliveries.post") && {
                      path: "post",
                      label: t("post"),
                      text: t("postText"),
                    },
                ]}
              />
            </ActionBar>
          )
        }
      />
      <QueryState query={delivery}>{(data) => <Delivery delivery={data} />}</QueryState>
    </>
  );
}

function Delivery({ delivery }: { delivery: DeliveryDetail }) {
  const t = useTranslations("Deliveries");
  const documentT = useTranslations("Documents");
  const salesT = useTranslations("Sales");
  const dealersT = useTranslations("Dealers");
  const format = useFormatters();
  const { permissions } = useSession();
  const { id, status, order, invoice, dealer, lines } = delivery;
  const mayCreate = permissions.includes("deliveries.create");

  return (
    <div className="space-y-4">
      <Card title={documentT("details")}>
        <Facts
          items={[
            [salesT("dealer"), `${dealer.name} (${dealer.code})`],
            [
              t("order"),
              permissions.includes("orders.view") ? (
                <TextLink href={`/orders/${order.id}`}>{order.number}</TextLink>
              ) : (
                order.number
              ),
            ],
            [
              t("invoice"),
              invoice && <TextLink href={`/invoices/${invoice.id}`}>{invoice.number}</TextLink>,
            ],
            [documentT("date"), format.date(delivery.date)],
            [t("vehicle"), delivery.vehicle],
            [t("driver"), delivery.driver],
            [t("contact"), delivery.contact],
            [dealersT("deliveryAddress"), order.deliveryAddress],
            [documentT("note"), delivery.note],
          ]}
        />
      </Card>
      <Card title={documentT("items")}>
        <DataTable
          caption={documentT("items")}
          columns={[
            {
              key: "item",
              header: documentT("item"),
              cell: ({ item }) => <TwoLines first={item.name} second={item.sku} />,
            },
            {
              key: "ordered",
              header: t("ordered"),
              align: "end",
              cell: (row) => format.number(row.ordered),
            },
            {
              key: "quantity",
              header: t("goesOut"),
              align: "end",
              cell: (row) => `${format.number(row.quantity)} ${row.unit.name}`,
            },
          ]}
          rows={lines}
          rowKey={(row) => row.id}
        />
      </Card>
      <AttachmentsCard
        path={`/deliveries/${id}`}
        mayAdd={mayCreate}
        mayRemove={mayCreate && status === "DRAFT"}
      />
    </div>
  );
}

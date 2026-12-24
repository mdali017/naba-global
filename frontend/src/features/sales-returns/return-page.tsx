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
import { Totals } from "@/components/shared/totals";
import { TwoLines } from "@/components/shared/two-lines";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import { type SalesReturnDetail, salesReturnsApi } from "./api";

export function ReturnPage({ id }: { id: string }) {
  const t = useTranslations("SalesReturns");
  const documentT = useTranslations("Documents");
  const commonT = useTranslations("Common");
  const { permissions } = useSession();
  const row = salesReturnsApi.useOne(id);
  const act = salesReturnsApi.useAct(id);
  const mayCreate = permissions.includes("returns.create");
  const mayApprove = permissions.includes("returns.approve");
  const { status, number } = row.data ?? {};
  const isDraft = status === "DRAFT";
  const isPending = status === "PENDING";

  return (
    <>
      <PageHeader
        title={number ?? t("return")}
        meta={status && <DocumentStatusBadge status={status} />}
        actions={
          status && (
            <ActionBar>
              {isDraft && mayCreate && (
                <ButtonLink variant="secondary" href={`/returns/${id}/edit`}>
                  {commonT("edit")}
                </ButtonLink>
              )}
              {status === "POSTED" && (
                <PrintButton
                  prints={[
                    { label: t("creditNote"), path: `/sales-returns/${id}/pdf`, name: number! },
                  ]}
                />
              )}
              <DocumentActions
                act={act}
                actions={[
                  (isDraft || isPending) &&
                    mayCreate && {
                      path: "cancel",
                      label: documentT("cancelDraft"),
                      text: documentT("cancelDraftText"),
                      variant: "danger",
                    },
                  isPending &&
                    mayApprove && {
                      path: "send-back",
                      label: documentT("sendBack"),
                      text: documentT("sendBackText"),
                      variant: "secondary",
                      needsReason: true,
                    },
                  isPending &&
                    mayApprove && {
                      path: "approve",
                      label: documentT("approve"),
                      text: t("approveText"),
                    },
                  isDraft &&
                    mayCreate && {
                      path: "submit",
                      label: documentT("submit"),
                      text: documentT("submitText"),
                    },
                  status === "POSTED" &&
                    mayApprove && {
                      path: "reverse",
                      label: documentT("reverse"),
                      text: documentT("reverseText"),
                      variant: "danger",
                      needsReason: true,
                    },
                ]}
              />
            </ActionBar>
          )
        }
      />
      <QueryState query={row}>{(data) => <Return row={data} />}</QueryState>
    </>
  );
}

function Return({ row }: { row: SalesReturnDetail }) {
  const t = useTranslations("SalesReturns");
  const documentT = useTranslations("Documents");
  const ordersT = useTranslations("Orders");
  const invoicesT = useTranslations("Invoices");
  const salesT = useTranslations("Sales");
  const shareT = useTranslations("ShareOut");
  const format = useFormatters();
  const { permissions } = useSession();
  const { id, status, lines, invoice, dealer, advance } = row;
  const mayCreate = permissions.includes("returns.create");
  const isWaiting = status === "DRAFT" || status === "PENDING";

  return (
    <div className="space-y-4">
      <Card title={documentT("details")}>
        <Facts
          items={[
            [salesT("dealer"), `${dealer.name} (${dealer.code})`],
            [
              invoicesT("invoice"),
              permissions.includes("invoices.view") ? (
                <TextLink href={`/invoices/${invoice.id}`}>{invoice.number}</TextLink>
              ) : (
                invoice.number
              ),
            ],
            [documentT("date"), format.date(row.date)],
            [documentT("reason"), row.reason],
            [shareT("advance"), Number(advance) > 0 && format.money(advance)],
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
              key: "sold",
              header: t("sold"),
              align: "end",
              cell: (line) => `${format.number(line.sold)} ${line.unitName}`,
            },
            {
              key: "good",
              header: t("good"),
              align: "end",
              cell: (line) => format.number(line.good),
            },
            {
              key: "damaged",
              header: t("damaged"),
              align: "end",
              cell: (line) => format.number(line.damaged),
            },
          ]}
          rows={lines}
          rowKey={(line) => line.id}
        />
        <div className="mt-4 ml-auto max-w-sm border-t border-border pt-4">
          <Totals
            rows={
              Number(row.taxAmount) > 0
                ? [
                    [ordersT("net"), format.money(row.netAmount)],
                    [ordersT("tax"), format.money(row.taxAmount)],
                  ]
                : []
            }
            total={[t(isWaiting ? "willCredit" : "credited"), format.money(row.total)]}
          />
        </div>
      </Card>
      <AttachmentsCard
        path={`/sales-returns/${id}`}
        mayAdd={mayCreate}
        mayRemove={mayCreate && status === "DRAFT"}
      />
    </div>
  );
}

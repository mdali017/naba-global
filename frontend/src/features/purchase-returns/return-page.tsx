"use client";

import { useTranslations } from "next-intl";
import { AttachmentsCard } from "@/components/shared/attachments-card";
import { DataTable } from "@/components/shared/data-table";
import { ActionBar, DocumentActions } from "@/components/shared/document-actions";
import { DocumentStatusBadge } from "@/components/shared/document-status-badge";
import { Facts } from "@/components/shared/facts";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { TextLink } from "@/components/shared/text-link";
import { TwoLines } from "@/components/shared/two-lines";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import { purchaseReturnsApi } from "./api";

export function ReturnPage({ id }: { id: string }) {
  const t = useTranslations("GoodsReceipts");
  const documentT = useTranslations("Documents");
  const commonT = useTranslations("Common");
  const format = useFormatters();
  const { permissions } = useSession();
  const row = purchaseReturnsApi.useOne(id);
  const act = purchaseReturnsApi.useAct(id);
  const mayCreate = permissions.includes("goodsReceipts.create");
  // Posting a return changes what we owe, so it needs the same permission as a reversal.
  const mayPost = permissions.includes("goodsReceipts.reverse");
  const isDraft = row.data?.status === "DRAFT";

  return (
    <>
      <PageHeader
        title={row.data?.number ?? t("purchaseReturn")}
        meta={row.data && <DocumentStatusBadge status={row.data.status} />}
        actions={
          row.data && (
            <ActionBar>
              {isDraft && mayCreate && (
                <ButtonLink variant="secondary" href={`/goods-receipts/returns/${id}/edit`}>
                  {commonT("edit")}
                </ButtonLink>
              )}
              <DocumentActions
                act={act}
                actions={[
                  isDraft &&
                    mayCreate && {
                      path: "cancel",
                      label: documentT("cancelDraft"),
                      text: documentT("cancelDraftText"),
                      variant: "danger",
                    },
                  row.data.status === "POSTED" &&
                    mayPost && {
                      path: "reverse",
                      label: documentT("reverse"),
                      text: documentT("reverseText"),
                      variant: "danger",
                      needsReason: true,
                    },
                  isDraft &&
                    mayPost && {
                      path: "post",
                      label: t("postReturn"),
                      text: t("postReturnText"),
                    },
                ]}
              />
            </ActionBar>
          )
        }
      />
      <QueryState query={row}>
        {(data) => (
          <div className="space-y-4">
            {isDraft && !mayPost && <p className="text-sm text-muted">{t("waitsForAdmin")}</p>}
            <Card title={documentT("details")}>
              <Facts
                items={[
                  [documentT("supplier"), data.supplier.name],
                  [
                    t("receipt"),
                    <TextLink key="receipt" href={`/goods-receipts/${data.receipt.id}`}>
                      {data.receipt.number}
                    </TextLink>,
                  ],
                  [documentT("date"), format.date(data.date)],
                  [documentT("reason"), data.reason],
                  [t("creditTotal"), data.total && !isDraft && format.money(data.total)],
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
                    key: "accepted",
                    header: t("accepted"),
                    align: "end",
                    cell: (line) => `${format.number(line.accepted)} ${line.unit.name}`,
                  },
                  {
                    key: "quantity",
                    header: t("goesBack"),
                    align: "end",
                    cell: (line) => `${format.number(line.quantity)} ${line.unit.name}`,
                  },
                ]}
                rows={data.lines}
                rowKey={(line) => line.id}
              />
            </Card>
            <AttachmentsCard
              path={`/purchase-returns/${id}`}
              mayAdd={mayCreate}
              mayRemove={mayCreate && isDraft}
            />
          </div>
        )}
      </QueryState>
    </>
  );
}

"use client";

import { useTranslations } from "next-intl";
import { AttachmentsCard } from "@/components/shared/attachments-card";
import { type Column, DataTable } from "@/components/shared/data-table";
import { ActionBar, DocumentActions } from "@/components/shared/document-actions";
import { DocumentStatusBadge } from "@/components/shared/document-status-badge";
import { Facts } from "@/components/shared/facts";
import { OpenLink } from "@/components/shared/open-link";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { TextLink } from "@/components/shared/text-link";
import { TwoLines } from "@/components/shared/two-lines";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import { type GoodsReceiptDetail, goodsReceiptsApi, type ReceiptLine } from "./api";

export function ReceiptPage({ id }: { id: string }) {
  const t = useTranslations("GoodsReceipts");
  const receipt = goodsReceiptsApi.useOne(id);
  return (
    <>
      <PageHeader
        title={receipt.data?.number ?? t("receipt")}
        meta={receipt.data && <DocumentStatusBadge status={receipt.data.status} />}
        actions={receipt.data && <Actions receipt={receipt.data} />}
      />
      <QueryState query={receipt}>{(data) => <Receipt receipt={data} />}</QueryState>
    </>
  );
}

function Actions({ receipt }: { receipt: GoodsReceiptDetail }) {
  const t = useTranslations("GoodsReceipts");
  const documentT = useTranslations("Documents");
  const commonT = useTranslations("Common");
  const { permissions } = useSession();
  const act = goodsReceiptsApi.useAct(receipt.id);
  const { id, status, bill, returns, order } = receipt;
  const may = (permission: string) => permissions.includes(permission);
  const isDraft = status === "DRAFT";
  const isPosted = status === "POSTED";
  const isFree = !bill && !returns.some((row) => ["DRAFT", "POSTED"].includes(row.status));

  return (
    <ActionBar>
      {isDraft && may("goodsReceipts.create") && (
        <ButtonLink variant="secondary" href={`/goods-receipts/${id}/edit`}>
          {commonT("edit")}
        </ButtonLink>
      )}
      <DocumentActions
        act={act}
        actions={[
          isDraft &&
            may("goodsReceipts.create") && {
              path: "cancel",
              label: documentT("cancelDraft"),
              text: documentT("cancelDraftText"),
              variant: "danger",
            },
          isPosted &&
            isFree &&
            may("goodsReceipts.reverse") && {
              path: "reverse",
              label: documentT("reverse"),
              text: t("reverseText"),
              variant: "danger",
              needsReason: true,
            },
          isDraft &&
            may("goodsReceipts.post") && { path: "post", label: t("post"), text: t("postText") },
        ]}
      />
      {isPosted && may("goodsReceipts.create") && (
        <ButtonLink variant="secondary" href={`/goods-receipts/returns/new?receipt=${id}`}>
          {t("giveBack")}
        </ButtonLink>
      )}
      {isPosted && !bill && may("supplierBills.create") && (
        <ButtonLink href={`/supplier-bills/new?supplier=${order.supplier.id}&receipt=${id}`}>
          {t("enterBill")}
        </ButtonLink>
      )}
    </ActionBar>
  );
}

function Receipt({ receipt }: { receipt: GoodsReceiptDetail }) {
  const t = useTranslations("GoodsReceipts");
  const documentT = useTranslations("Documents");
  const usersT = useTranslations("Users");
  const format = useFormatters();
  const { permissions } = useSession();
  const { order, bill, lines, returns, status, value } = receipt;

  const amount = (
    key: "accepted" | "damaged" | "rejected" | "returned",
  ): Column<ReceiptLine> => ({
    key,
    header: t(key),
    align: "end",
    cell: (row) => format.number(row[key]),
  });
  const columns: Column<ReceiptLine>[] = [
    {
      key: "item",
      header: documentT("item"),
      cell: ({ item }) => <TwoLines first={item.name} second={item.sku} />,
    },
    {
      key: "ordered",
      header: t("ordered"),
      align: "end",
      cell: (row) => `${format.number(row.ordered)} ${row.unit.name}`,
    },
    amount("accepted"),
    amount("damaged"),
    amount("rejected"),
  ];
  if (returns.length > 0) columns.push(amount("returned"));
  if (value && status !== "DRAFT") {
    columns.push({
      key: "value",
      header: documentT("value"),
      align: "end",
      cell: (row) => format.money(row.value!),
    });
  }

  return (
    <div className="space-y-4">
      <Card title={documentT("details")}>
        <Facts
          items={[
            [documentT("supplier"), order.supplier.name],
            [
              t("order"),
              <TextLink key="order" href={`/purchase-orders/${order.id}`}>
                {order.number}
              </TextLink>,
            ],
            [documentT("date"), format.date(receipt.date)],
            [t("challanNumber"), receipt.challanNumber],
            [
              t("bill"),
              bill &&
                (permissions.includes("supplierBills.view") ? (
                  <TextLink href={`/supplier-bills/${bill.id}`}>{bill.number}</TextLink>
                ) : (
                  bill.number
                )),
            ],
            [documentT("value"), value && status !== "DRAFT" && format.money(value)],
            [documentT("note"), receipt.note],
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
      </Card>
      {returns.length > 0 && (
        <Card title={t("returnsTab")}>
          <DataTable
            caption={t("returnsTab")}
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
                cell: (row) => (
                  <OpenLink href={`/goods-receipts/returns/${row.id}`} name={row.number} />
                ),
              },
            ]}
            rows={returns}
            rowKey={(row) => row.id}
          />
        </Card>
      )}
      <AttachmentsCard
        path={`/goods-receipts/${receipt.id}`}
        mayAdd={permissions.includes("goodsReceipts.create")}
        mayRemove={permissions.includes("goodsReceipts.create") && status === "DRAFT"}
      />
    </div>
  );
}

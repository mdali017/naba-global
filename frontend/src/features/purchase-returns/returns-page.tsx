"use client";

import { useTranslations } from "next-intl";
import type { Column } from "@/components/shared/data-table";
import { DocumentList } from "@/components/shared/document-list";
import { DocumentStatusBadge } from "@/components/shared/document-status-badge";
import { PageHeader } from "@/components/shared/page-header";
import { TwoLines } from "@/components/shared/two-lines";
import { ReceiptsTabs } from "@/features/goods-receipts/receipts-tabs";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import { useListParams } from "@/lib/use-list-params";
import { type PurchaseReturn, purchaseReturnsApi } from "./api";

export function ReturnsPage() {
  const t = useTranslations("GoodsReceipts");
  const documentT = useTranslations("Documents");
  const navT = useTranslations("Nav");
  const usersT = useTranslations("Users");
  const format = useFormatters();
  const { permissions } = useSession();
  const seesCost = permissions.includes("cost.view");
  const list = useListParams();

  const columns: Column<PurchaseReturn>[] = [
    {
      key: "number",
      header: documentT("number"),
      cell: (row) => <TwoLines first={row.number} second={row.supplier.name} />,
    },
    { key: "receipt", header: t("receipt"), cell: (row) => row.receipt.number },
    { key: "date", header: documentT("date"), nowrap: true, cell: (row) => format.date(row.date) },
    { key: "reason", header: documentT("reason"), cell: (row) => row.reason },
    {
      key: "status",
      header: usersT("status"),
      cell: (row) => <DocumentStatusBadge status={row.status} />,
    },
  ];
  if (seesCost) {
    columns.push({
      key: "total",
      header: documentT("total"),
      align: "end",
      cell: (row) => (row.status === "DRAFT" ? "–" : row.total && format.money(row.total)),
    });
  }

  return (
    <>
      <PageHeader title={navT("goodsReceipts")} />
      <ReceiptsTabs />
      <p className="mb-4 max-w-2xl text-sm text-muted">{t("returnsHint")}</p>
      <DocumentList
        label={t("returnsTab")}
        searchHint={t("searchHint")}
        query={purchaseReturnsApi.useList(list[0])}
        list={list}
        statuses={["DRAFT", "POSTED", "REVERSED", "CANCELLED"]}
        columns={columns}
        hrefOf={(row) => `/goods-receipts/returns/${row.id}`}
        editHrefOf={(row) =>
          row.status === "DRAFT" && permissions.includes("goodsReceipts.create")
            ? `/goods-receipts/returns/${row.id}/edit`
            : null
        }
      />
    </>
  );
}

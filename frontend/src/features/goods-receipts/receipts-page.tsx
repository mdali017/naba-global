"use client";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import type { Column } from "@/components/shared/data-table";
import { DocumentList } from "@/components/shared/document-list";
import { DocumentStatusBadge } from "@/components/shared/document-status-badge";
import { PageHeader } from "@/components/shared/page-header";
import { TwoLines } from "@/components/shared/two-lines";
import { ButtonLink } from "@/components/ui/button";
import { SupplierFilter } from "@/features/suppliers/supplier-select";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import { useListParams } from "@/lib/use-list-params";
import { type GoodsReceipt, goodsReceiptsApi } from "./api";
import { ReceiptsTabs } from "./receipts-tabs";

export function ReceiptsPage() {
  const t = useTranslations("GoodsReceipts");
  const documentT = useTranslations("Documents");
  const navT = useTranslations("Nav");
  const usersT = useTranslations("Users");
  const format = useFormatters();
  const { permissions } = useSession();
  const list = useListParams();
  const [params, change] = list;

  const columns: Column<GoodsReceipt>[] = [
    {
      key: "number",
      header: documentT("number"),
      cell: (row) => <TwoLines first={row.number} second={row.order.supplier.name} />,
    },
    { key: "order", header: t("order"), cell: (row) => row.order.number },
    { key: "date", header: documentT("date"), nowrap: true, cell: (row) => format.date(row.date) },
    {
      key: "status",
      header: usersT("status"),
      cell: (row) => <DocumentStatusBadge status={row.status} />,
    },
    { key: "bill", header: t("bill"), cell: (row) => row.bill?.number ?? "–" },
  ];
  if (permissions.includes("cost.view")) {
    columns.push({
      key: "value",
      header: documentT("value"),
      align: "end",
      cell: (row) => row.value && format.money(row.value),
    });
  }

  return (
    <>
      <PageHeader
        title={navT("goodsReceipts")}
        actions={
          permissions.includes("goodsReceipts.create") && (
            <ButtonLink href="/goods-receipts/new" className="w-full sm:w-auto">
              <Plus aria-hidden className="size-4" />
              {t("add")}
            </ButtonLink>
          )
        }
      />
      <ReceiptsTabs />
      <DocumentList
        label={t("receiptsTab")}
        searchHint={t("searchHint")}
        query={goodsReceiptsApi.useList(params)}
        list={list}
        statuses={["DRAFT", "POSTED", "REVERSED", "CANCELLED"]}
        columns={columns}
        hrefOf={(row) => `/goods-receipts/${row.id}`}
        editHrefOf={(row) =>
          row.status === "DRAFT" && permissions.includes("goodsReceipts.create")
            ? `/goods-receipts/${row.id}/edit`
            : null
        }
        filterNames={["supplierId"]}
        filters={
          <SupplierFilter
            value={params.get("supplierId") ?? ""}
            onChange={(supplierId) => change({ supplierId })}
          />
        }
      />
    </>
  );
}

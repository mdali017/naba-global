"use client";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import type { Column } from "@/components/shared/data-table";
import { DocumentList } from "@/components/shared/document-list";
import { DocumentStatusBadge } from "@/components/shared/document-status-badge";
import { PageHeader } from "@/components/shared/page-header";
import { TwoLines } from "@/components/shared/two-lines";
import { ButtonLink } from "@/components/ui/button";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import { useListParams } from "@/lib/use-list-params";
import { type Production, productionApi } from "./api";

export function ProductionsPage() {
  const t = useTranslations("Production");
  const documentT = useTranslations("Documents");
  const navT = useTranslations("Nav");
  const usersT = useTranslations("Users");
  const format = useFormatters();
  const { permissions } = useSession();
  const list = useListParams();
  const isPosted = ({ status }: Production) => status === "POSTED" || status === "REVERSED";

  const columns: Column<Production>[] = [
    {
      key: "number",
      header: documentT("number"),
      cell: (row) => <TwoLines first={row.number} second={row.operator} />,
    },
    { key: "date", header: documentT("date"), nowrap: true, cell: (row) => format.date(row.date) },
    {
      key: "output",
      header: t("output"),
      cell: ({ outputItem }) => <TwoLines first={outputItem.name} second={outputItem.sku} />,
    },
    {
      key: "quantity",
      header: t("goodQuantity"),
      align: "end",
      cell: (row) => `${format.number(row.goodQuantity)} ${row.outputItem.unit.name}`,
    },
    {
      key: "status",
      header: usersT("status"),
      cell: (row) => <DocumentStatusBadge status={row.status} />,
    },
  ];
  if (permissions.includes("cost.view")) {
    columns.push({
      key: "cost",
      header: t("unitCost"),
      align: "end",
      cell: (row) => (isPosted(row) ? format.money(row.unitCost!) : "–"),
    });
  }

  return (
    <>
      <PageHeader
        title={navT("production")}
        actions={
          permissions.includes("production.create") && (
            <ButtonLink href="/production/new" className="w-full sm:w-auto">
              <Plus aria-hidden className="size-4" />
              {t("add")}
            </ButtonLink>
          )
        }
      />
      <DocumentList
        label={navT("production")}
        searchHint={t("searchHint")}
        query={productionApi.useList(list[0])}
        list={list}
        statuses={["DRAFT", "PENDING", "POSTED", "REVERSED", "CANCELLED"]}
        columns={columns}
        hrefOf={(row) => `/production/${row.id}`}
        editHrefOf={(row) =>
          row.status === "DRAFT" && permissions.includes("production.create")
            ? `/production/${row.id}/edit`
            : null
        }
      />
    </>
  );
}

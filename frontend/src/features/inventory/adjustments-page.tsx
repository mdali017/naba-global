"use client";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import type { Column } from "@/components/shared/data-table";
import { DocumentList } from "@/components/shared/document-list";
import { DocumentStatusBadge } from "@/components/shared/document-status-badge";
import { PageHeader } from "@/components/shared/page-header";
import { TwoLines } from "@/components/shared/two-lines";
import { ButtonLink } from "@/components/ui/button";
import { SelectField } from "@/components/ui/select-field";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import { useListParams } from "@/lib/use-list-params";
import { type Adjustment, adjustmentsApi, adjustmentTypes } from "./api";
import { InventoryTabs } from "./inventory-tabs";

export function AdjustmentsPage() {
  const t = useTranslations("Inventory");
  const typeT = useTranslations("AdjustmentTypes");
  const documentT = useTranslations("Documents");
  const navT = useTranslations("Nav");
  const listT = useTranslations("List");
  const usersT = useTranslations("Users");
  const format = useFormatters();
  const { permissions } = useSession();
  const list = useListParams();
  const [params, change] = list;

  const columns: Column<Adjustment>[] = [
    {
      key: "number",
      header: documentT("number"),
      cell: (row) => <TwoLines first={row.number} second={row.reason} />,
    },
    { key: "type", header: t("adjustmentType"), cell: (row) => typeT(row.type) },
    { key: "date", header: documentT("date"), nowrap: true, cell: (row) => format.date(row.date) },
    {
      key: "items",
      header: documentT("items"),
      align: "end",
      cell: (row) => format.number(row.items),
    },
    {
      key: "status",
      header: usersT("status"),
      cell: (row) => <DocumentStatusBadge status={row.status} />,
    },
  ];
  if (permissions.includes("cost.view")) {
    columns.push({
      key: "value",
      header: t("value"),
      align: "end",
      cell: (row) =>
        row.status === "POSTED" || row.status === "REVERSED" ? format.money(row.value!) : "–",
    });
  }

  return (
    <>
      <PageHeader
        title={navT("inventory")}
        actions={
          permissions.includes("inventory.create") && (
            <ButtonLink href="/inventory/adjustments/new" className="w-full sm:w-auto">
              <Plus aria-hidden className="size-4" />
              {t("addAdjustment")}
            </ButtonLink>
          )
        }
      />
      <InventoryTabs />
      <DocumentList
        label={t("adjustmentsTab")}
        searchHint={t("adjustmentsSearchHint")}
        query={adjustmentsApi.useList(params)}
        list={list}
        statuses={["DRAFT", "PENDING", "POSTED", "REVERSED", "CANCELLED"]}
        columns={columns}
        hrefOf={(row) => `/inventory/adjustments/${row.id}`}
        editHrefOf={(row) =>
          row.status === "DRAFT" && permissions.includes("inventory.create")
            ? `/inventory/adjustments/${row.id}/edit`
            : null
        }
        filterNames={["type"]}
        filters={
          <SelectField
            label={t("adjustmentType")}
            value={params.get("type") ?? ""}
            onChange={(event) => change({ type: event.target.value })}
            options={[
              { value: "", label: listT("all") },
              ...adjustmentTypes.map((type) => ({ value: type, label: typeT(type) })),
            ]}
          />
        }
      />
    </>
  );
}

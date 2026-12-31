"use client";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import type { Column } from "@/components/shared/data-table";
import { DocumentList } from "@/components/shared/document-list";
import { DocumentStatusBadge } from "@/components/shared/document-status-badge";
import { PageHeader } from "@/components/shared/page-header";
import { TwoLines } from "@/components/shared/two-lines";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { SelectField } from "@/components/ui/select-field";
import { SupplierFilter } from "@/features/suppliers/supplier-select";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import { useListParams } from "@/lib/use-list-params";
import { type SupplierBill, supplierBillsApi } from "./api";

export function BillsPage() {
  const t = useTranslations("SupplierBills");
  const documentT = useTranslations("Documents");
  const navT = useTranslations("Nav");
  const listT = useTranslations("List");
  const usersT = useTranslations("Users");
  const format = useFormatters();
  const { permissions } = useSession();
  const list = useListParams();
  const [params, change] = list;

  const columns: Column<SupplierBill>[] = [
    {
      key: "number",
      header: documentT("number"),
      cell: (row) => <TwoLines first={row.number} second={row.supplier.name} />,
    },
    { key: "invoice", header: t("invoiceNumber"), cell: (row) => row.invoiceNumber },
    {
      key: "due",
      header: t("dueDate"),
      cell: (row) => (
        <TwoLines
          first={format.date(row.dueDate)}
          second={row.overdue && <Badge tone="danger">{t("overdue")}</Badge>}
        />
      ),
    },
    {
      key: "status",
      header: usersT("status"),
      cell: (row) => <DocumentStatusBadge status={row.status} />,
    },
    {
      key: "total",
      header: documentT("total"),
      align: "end",
      cell: (row) => format.money(row.total),
    },
    {
      key: "open",
      header: t("open"),
      align: "end",
      cell: (row) => (row.status === "POSTED" ? format.money(row.open) : "–"),
    },
  ];

  return (
    <>
      <PageHeader
        title={navT("supplierBills")}
        actions={
          permissions.includes("supplierBills.create") && (
            <ButtonLink href="/supplier-bills/new" className="w-full sm:w-auto">
              <Plus aria-hidden className="size-4" />
              {t("add")}
            </ButtonLink>
          )
        }
      />
      <DocumentList
        label={navT("supplierBills")}
        searchHint={t("searchHint")}
        query={supplierBillsApi.useList(params)}
        list={list}
        statuses={["DRAFT", "POSTED", "REVERSED", "CANCELLED"]}
        columns={columns}
        hrefOf={(row) => `/supplier-bills/${row.id}`}
        editHrefOf={(row) =>
          row.status === "DRAFT" && permissions.includes("supplierBills.create")
            ? `/supplier-bills/${row.id}/edit`
            : null
        }
        filterNames={["supplierId", "overdue"]}
        filters={
          <>
            <SupplierFilter
              value={params.get("supplierId") ?? ""}
              onChange={(supplierId) => change({ supplierId })}
            />
            <SelectField
              label={t("dueDate")}
              value={params.get("overdue") ?? ""}
              onChange={(event) => change({ overdue: event.target.value })}
              options={[
                { value: "", label: listT("all") },
                { value: "true", label: t("overdue") },
              ]}
            />
          </>
        }
      />
    </>
  );
}

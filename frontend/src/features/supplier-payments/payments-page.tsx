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
import { paymentMethodNames } from "@/features/money-accounts/payment-methods";
import { SupplierFilter } from "@/features/suppliers/supplier-select";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import { useListParams } from "@/lib/use-list-params";
import { type SupplierPayment, supplierPaymentsApi } from "./api";

export function PaymentsPage() {
  const t = useTranslations("SupplierPayments");
  const documentT = useTranslations("Documents");
  const methodT = useTranslations("PaymentMethods");
  const navT = useTranslations("Nav");
  const listT = useTranslations("List");
  const usersT = useTranslations("Users");
  const format = useFormatters();
  const { permissions } = useSession();
  const list = useListParams();
  const [params, change] = list;

  const columns: Column<SupplierPayment>[] = [
    {
      key: "number",
      header: documentT("number"),
      cell: (row) => <TwoLines first={row.number} second={row.supplier.name} />,
    },
    { key: "date", header: documentT("date"), nowrap: true, cell: (row) => format.date(row.date) },
    {
      key: "method",
      header: t("method"),
      cell: (row) => <TwoLines first={methodT(row.method)} second={row.account.name} />,
    },
    {
      key: "status",
      header: usersT("status"),
      cell: (row) => <DocumentStatusBadge status={row.status} />,
    },
    {
      key: "advance",
      header: t("advance"),
      align: "end",
      cell: (row) => (row.status === "POSTED" ? format.money(row.advance) : "–"),
    },
    {
      key: "amount",
      header: t("amount"),
      align: "end",
      cell: (row) => format.money(row.amount),
    },
  ];

  return (
    <>
      <PageHeader
        title={navT("supplierPayments")}
        actions={
          permissions.includes("supplierPayments.create") && (
            <ButtonLink href="/supplier-payments/new" className="w-full sm:w-auto">
              <Plus aria-hidden className="size-4" />
              {t("add")}
            </ButtonLink>
          )
        }
      />
      <DocumentList
        label={navT("supplierPayments")}
        searchHint={t("searchHint")}
        query={supplierPaymentsApi.useList(params)}
        list={list}
        statuses={["DRAFT", "POSTED", "REVERSED", "CANCELLED"]}
        columns={columns}
        hrefOf={(row) => `/supplier-payments/${row.id}`}
        editHrefOf={(row) =>
          row.status === "DRAFT" && permissions.includes("supplierPayments.create")
            ? `/supplier-payments/${row.id}/edit`
            : null
        }
        filterNames={["supplierId", "method"]}
        filters={
          <>
            <SupplierFilter
              value={params.get("supplierId") ?? ""}
              onChange={(supplierId) => change({ supplierId })}
            />
            <SelectField
              label={t("method")}
              value={params.get("method") ?? ""}
              onChange={(event) => change({ method: event.target.value })}
              options={[
                { value: "", label: listT("all") },
                ...paymentMethodNames.map((method) => ({ value: method, label: methodT(method) })),
              ]}
            />
          </>
        }
      />
    </>
  );
}

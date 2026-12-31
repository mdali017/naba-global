"use client";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { ActionBar } from "@/components/shared/document-actions";
import { DocumentList } from "@/components/shared/document-list";
import { DocumentStatusBadge } from "@/components/shared/document-status-badge";
import { ExportButton } from "@/components/shared/export-button";
import { PageHeader } from "@/components/shared/page-header";
import { TwoLines } from "@/components/shared/two-lines";
import { ButtonLink } from "@/components/ui/button";
import { SelectField } from "@/components/ui/select-field";
import { DealerFilter } from "@/features/dealers/dealer-select";
import { paymentMethodNames } from "@/features/money-accounts/payment-methods";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import { useListParams } from "@/lib/use-list-params";
import { paymentStatuses, paymentsApi } from "./api";
import { PaymentsTabs } from "./payments-tabs";

export function PaymentsPage() {
  const t = useTranslations("Payments");
  const moneyT = useTranslations("Money");
  const documentT = useTranslations("Documents");
  const methodT = useTranslations("PaymentMethods");
  const navT = useTranslations("Nav");
  const listT = useTranslations("List");
  const usersT = useTranslations("Users");
  const format = useFormatters();
  const { permissions } = useSession();
  const list = useListParams();
  const [params, change] = list;
  const exportPath = paymentsApi.useExportPath(params);

  return (
    <>
      <PageHeader
        title={navT("payments")}
        actions={
          <ActionBar>
            {permissions.includes("payments.export") && (
              <ExportButton path={exportPath} name="payments" />
            )}
            {permissions.includes("payments.create") && (
              <ButtonLink href="/payments/new">
                <Plus aria-hidden className="size-4" />
                {t("add")}
              </ButtonLink>
            )}
          </ActionBar>
        }
      />
      <PaymentsTabs />
      <DocumentList
        label={t("paymentsTab")}
        searchHint={t("searchHint")}
        query={paymentsApi.useList(params)}
        list={list}
        statuses={paymentStatuses}
        columns={[
          {
            key: "number",
            header: documentT("number"),
            cell: (row) => <TwoLines first={row.number} second={row.dealer.name} />,
          },
          {
            key: "date",
            header: documentT("date"),
            nowrap: true,
            cell: (row) => format.date(row.date),
          },
          {
            key: "method",
            header: moneyT("method"),
            cell: (row) => <TwoLines first={methodT(row.method)} second={row.reference} />,
          },
          {
            key: "collector",
            header: t("collector"),
            cell: (row) => row.collector?.name ?? "–",
          },
          {
            key: "status",
            header: usersT("status"),
            cell: (row) => <DocumentStatusBadge status={row.status} />,
          },
          {
            key: "amount",
            header: t("amount"),
            align: "end",
            cell: (row) => format.money(row.amount),
          },
        ]}
        hrefOf={(row) => `/payments/${row.id}`}
        editHrefOf={(row) =>
          row.status === "CLAIMED" && permissions.includes("payments.create")
            ? `/payments/${row.id}/edit`
            : null
        }
        filterNames={["dealerId", "method"]}
        filters={
          <>
            <DealerFilter
              value={params.get("dealerId") ?? ""}
              onChange={(dealerId) => change({ dealerId })}
            />
            <SelectField
              label={moneyT("method")}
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

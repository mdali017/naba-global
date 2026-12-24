"use client";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { DocumentList } from "@/components/shared/document-list";
import { DocumentStatusBadge } from "@/components/shared/document-status-badge";
import { PageHeader } from "@/components/shared/page-header";
import { TwoLines } from "@/components/shared/two-lines";
import { ButtonLink } from "@/components/ui/button";
import { SelectField } from "@/components/ui/select-field";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import { useListParams } from "@/lib/use-list-params";
import { payoutsApi } from "./api";
import { SalariesTabs } from "./salaries-tabs";

export function PayoutsPage() {
  const t = useTranslations("Salaries");
  const documentT = useTranslations("Documents");
  const employeesT = useTranslations("Employees");
  const usersT = useTranslations("Users");
  const listT = useTranslations("List");
  const navT = useTranslations("Nav");
  const format = useFormatters();
  const { permissions } = useSession();
  const list = useListParams();
  const [params, change] = list;

  return (
    <>
      <PageHeader
        title={navT("salaryPayments")}
        actions={
          permissions.includes("salaryPayments.post") && (
            <ButtonLink href="/salary-payments/payments/new" className="w-full sm:w-auto">
              <Plus aria-hidden className="size-4" />
              {t("giveAdvance")}
            </ButtonLink>
          )
        }
      />
      <SalariesTabs />
      <DocumentList
        label={t("payoutsTab")}
        searchHint={t("payoutsHint")}
        query={payoutsApi.useList(params)}
        list={list}
        statuses={["POSTED", "REVERSED"]}
        columns={[
          {
            key: "number",
            header: documentT("number"),
            cell: (row) => <TwoLines first={row.number} second={format.date(row.date)} />,
          },
          {
            key: "employee",
            header: employeesT("employee"),
            cell: (row) => (
              <TwoLines
                first={row.employee.name}
                second={
                  row.salary
                    ? t("salaryOf", { month: format.monthYear(row.salary.month) })
                    : t("advance")
                }
              />
            ),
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
        hrefOf={(row) => `/salary-payments/payments/${row.id}`}
        filterNames={["kind"]}
        filters={
          <SelectField
            label={t("kind")}
            value={params.get("kind") ?? ""}
            onChange={(event) => change({ kind: event.target.value })}
            options={[
              { value: "", label: listT("all") },
              { value: "salary", label: t("salary") },
              { value: "advance", label: t("advance") },
            ]}
          />
        }
      />
    </>
  );
}

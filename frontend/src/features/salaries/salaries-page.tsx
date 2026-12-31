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
import { salariesApi, usePeople } from "./api";
import { useMonthOptions } from "./months";
import { SalariesTabs } from "./salaries-tabs";

export function SalariesPage() {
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
  const { data: people = [] } = usePeople();
  const all = { value: "", label: listT("all") };

  return (
    <>
      <PageHeader
        title={navT("salaryPayments")}
        actions={
          permissions.includes("salaryPayments.create") && (
            <ButtonLink href="/salary-payments/new" className="w-full sm:w-auto">
              <Plus aria-hidden className="size-4" />
              {t("add")}
            </ButtonLink>
          )
        }
      />
      <SalariesTabs />
      <DocumentList
        label={t("salariesTab")}
        searchHint={t("searchHint")}
        query={salariesApi.useList(params)}
        list={list}
        statuses={["DRAFT", "POSTED", "REVERSED", "CANCELLED"]}
        columns={[
          {
            key: "number",
            header: documentT("number"),
            cell: (row) => <TwoLines first={row.number} second={format.monthYear(row.month)} />,
          },
          {
            key: "employee",
            header: employeesT("employee"),
            cell: (row) => <TwoLines first={row.employee.name} second={row.employee.code} />,
          },
          {
            key: "status",
            header: usersT("status"),
            cell: (row) => <DocumentStatusBadge status={row.status} />,
          },
          {
            key: "toPay",
            header: t("toPay"),
            align: "end",
            cell: (row) => format.money(row.toPay),
          },
          {
            key: "open",
            header: t("open"),
            align: "end",
            cell: (row) => (row.status === "POSTED" ? format.money(row.open) : "–"),
          },
        ]}
        hrefOf={(row) => `/salary-payments/${row.id}`}
        editHrefOf={(row) =>
          row.status === "DRAFT" && permissions.includes("salaryPayments.create")
            ? `/salary-payments/${row.id}/edit`
            : null
        }
        filterNames={["employeeId", "month"]}
        filters={
          <>
            <SelectField
              label={employeesT("employee")}
              value={params.get("employeeId") ?? ""}
              onChange={(event) => change({ employeeId: event.target.value })}
              options={[all, ...people.map(({ id, name }) => ({ value: id, label: name }))]}
            />
            <SelectField
              label={t("month")}
              value={params.get("month") ?? ""}
              onChange={(event) => change({ month: event.target.value })}
              options={[all, ...useMonthOptions()]}
            />
          </>
        }
      />
    </>
  );
}

"use client";

import Decimal from "decimal.js";
import { Banknote, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { DocumentList } from "@/components/shared/document-list";
import { PageHeader } from "@/components/shared/page-header";
import { RowActions } from "@/components/shared/row-actions";
import { TwoLines } from "@/components/shared/two-lines";
import { Button } from "@/components/ui/button";
import { SelectField } from "@/components/ui/select-field";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import { useListParams } from "@/lib/use-list-params";
import { salariesApi, type Salary, usePeople } from "./api";
import { useMonthOptions } from "./months";
import { SalariesTabs } from "./salaries-tabs";
import {
  NewSalaryModal,
  PaySalaryModal,
  SalaryStatusBadge,
  ViewSalaryModal,
} from "./salary-modals";

const iconButtonClass =
  "inline-flex size-11 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-text transition-colors hover:bg-surface-hover disabled:opacity-60 lg:size-9";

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
  const mayCreate =
    permissions.includes("salaryPayments.create") && permissions.includes("salaryPayments.post");
  const mayPay = permissions.includes("salaryPayments.post");

  const [createOpen, setCreateOpen] = useState(false);
  const [viewingId, setViewingId] = useState<string | null>(null);
  const [paying, setPaying] = useState<Salary | null>(null);

  return (
    <>
      <PageHeader
        title={navT("salaryPayments")}
        actions={
          mayCreate && (
            <Button onClick={() => setCreateOpen(true)} className="w-full sm:w-auto">
              <Plus aria-hidden className="size-4" />
              {t("add")}
            </Button>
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
            cell: (row) => <SalaryStatusBadge row={row} />,
          },
          {
            key: "toPay",
            header: t("toPay"),
            align: "end",
            cell: (row) => format.money(row.toPay),
          },
          {
            key: "paid",
            header: t("paid"),
            align: "end",
            cell: (row) =>
              row.status === "POSTED" ? (
                <span className={new Decimal(row.paid).gt(0) ? "text-success" : undefined}>
                  {format.money(row.paid)}
                </span>
              ) : (
                "–"
              ),
          },
          {
            key: "open",
            header: t("open"),
            align: "end",
            cell: (row) =>
              row.status === "POSTED" ? (
                <span className={new Decimal(row.open).gt(0) ? "text-danger" : undefined}>
                  {format.money(row.open)}
                </span>
              ) : (
                "–"
              ),
          },
        ]}
        hrefOf={(row) => `/salary-payments/${row.id}`}
        actionsOf={(row) => (
          <RowActions
            name={row.number}
            onView={() => setViewingId(row.id)}
            extra={
              mayPay && row.status === "POSTED" && new Decimal(row.open).gt(0) ? (
                <button
                  type="button"
                  className={iconButtonClass}
                  aria-label={`${t("pay")} ${row.number}`}
                  title={t("pay")}
                  onClick={() => setPaying(row)}
                >
                  <Banknote aria-hidden className="size-4" />
                </button>
              ) : undefined
            }
          />
        )}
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
      {createOpen && <NewSalaryModal onClose={() => setCreateOpen(false)} />}
      {viewingId && (
        <ViewSalaryModal
          id={viewingId}
          onClose={() => setViewingId(null)}
          onPay={
            mayPay
              ? (salary) => {
                  setViewingId(null);
                  setPaying(salary);
                }
              : undefined
          }
        />
      )}
      {paying && <PaySalaryModal salary={paying} onClose={() => setPaying(null)} />}
    </>
  );
}

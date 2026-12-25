"use client";

import { useTranslations } from "next-intl";
import { DataTable } from "@/components/shared/data-table";
import { ActionBar, DocumentActions } from "@/components/shared/document-actions";
import { DocumentStatusBadge } from "@/components/shared/document-status-badge";
import { Facts } from "@/components/shared/facts";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { TextLink } from "@/components/shared/text-link";
import { AmountField } from "@/components/ui/amount-field";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { TextField } from "@/components/ui/text-field";
import { useMoneyAccounts } from "@/features/money-accounts/api";
import { MoneyFields } from "@/features/money-accounts/money-fields";
import { today } from "@/lib/dates";
import { amountOf, optionalOf, textOf, trimAmount } from "@/lib/form";
import { useNewId } from "@/lib/new-id";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import { salariesApi, type SalaryDetail } from "./api";

export function SalaryPage({ id }: { id: string }) {
  const t = useTranslations("Salaries");
  const documentT = useTranslations("Documents");
  const commonT = useTranslations("Common");
  const { permissions } = useSession();
  const salary = salariesApi.useOne(id);
  const act = salariesApi.useAct(id);
  const { status, number, open = "0", paid = "0" } = salary.data ?? {};
  const isDraft = status === "DRAFT";
  const mayCreate = permissions.includes("salaryPayments.create");
  const mayPost = permissions.includes("salaryPayments.post");

  return (
    <>
      <PageHeader
        title={number ?? t("salary")}
        meta={status && <DocumentStatusBadge status={status} />}
        actions={
          status && (
            <ActionBar>
              {isDraft && mayCreate && (
                <ButtonLink variant="secondary" href={`/salary-payments/${id}/edit`}>
                  {commonT("edit")}
                </ButtonLink>
              )}
              <DocumentActions
                act={act}
                actions={[
                  isDraft &&
                    mayCreate && {
                      path: "cancel",
                      label: documentT("cancelDraft"),
                      text: documentT("cancelDraftText"),
                      variant: "danger",
                    },
                  isDraft && mayPost && { path: "post", label: t("post"), text: t("postText") },
                  status === "POSTED" &&
                    Number(paid) === 0 &&
                    permissions.includes("salaryPayments.reverse") && {
                      path: "reverse",
                      label: documentT("reverse"),
                      text: t("reverseText"),
                      variant: "danger",
                      needsReason: true,
                    },
                  Number(open) > 0 &&
                    mayPost && {
                      path: "pay",
                      label: t("pay"),
                      text: t("payText"),
                      fields: <PayFields open={open} />,
                      toBody: (form) => ({
                        id: textOf(form, "id"),
                        date: textOf(form, "date"),
                        amount: amountOf(form, "amount"),
                        method: textOf(form, "method"),
                        accountId: textOf(form, "accountId"),
                        reference: optionalOf(form, "reference"),
                      }),
                    },
                ]}
              />
            </ActionBar>
          )
        }
      />
      <QueryState query={salary}>{(data) => <Salary salary={data} />}</QueryState>
    </>
  );
}

/** Opened anew for every payment, so each one has its own id and a retry keeps it. */
function PayFields({ open }: { open: string }) {
  const t = useTranslations("Salaries");
  const documentT = useTranslations("Documents");
  const suppliersT = useTranslations("SupplierPayments");
  const id = useNewId();
  const accounts = useMoneyAccounts();
  return (
    <QueryState query={accounts}>
      {(data) => (
        <>
          <input type="hidden" name="id" value={id} />
          <AmountField
            label={t("amount")}
            name="amount"
            defaultValue={trimAmount(open)}
            required
          />
          <TextField
            label={documentT("date")}
            name="date"
            type="date"
            max={today()}
            defaultValue={today()}
            required
          />
          <MoneyFields accounts={data} accountLabel={suppliersT("account")} />
        </>
      )}
    </QueryState>
  );
}

function Salary({ salary }: { salary: SalaryDetail }) {
  const t = useTranslations("Salaries");
  const documentT = useTranslations("Documents");
  const employeesT = useTranslations("Employees");
  const suppliersT = useTranslations("SupplierPayments");
  const usersT = useTranslations("Users");
  const format = useFormatters();
  const isPosted = salary.status === "POSTED";

  return (
    <div className="space-y-4">
      <Card title={documentT("details")}>
        <Facts
          items={[
            [employeesT("employee"), `${salary.employee.name} (${salary.employee.code})`],
            [t("month"), format.monthYear(salary.month)],
            [t("payable"), format.money(salary.payable)],
            [t("deduction"), format.money(salary.deduction)],
            [t("advanceUsed"), format.money(salary.advanceUsed)],
            [t("toPay"), format.money(salary.toPay)],
            // A draft is not owed yet. Zeros would look as if it was paid.
            [t("paid"), isPosted ? format.money(salary.paid) : "–"],
            [t("open"), isPosted ? format.money(salary.open) : "–"],
            [documentT("note"), salary.note],
          ]}
        />
      </Card>
      <Card title={t("payments")}>
        <DataTable
          caption={t("payments")}
          emptyText={t("noPayments")}
          columns={[
            {
              key: "number",
              header: documentT("number"),
              cell: (row) => (
                <TextLink href={`/salary-payments/payments/${row.id}`}>{row.number}</TextLink>
              ),
            },
            {
              key: "date",
              header: documentT("date"),
              nowrap: true,
              cell: (row) => format.date(row.date),
            },
            { key: "account", header: suppliersT("account"), cell: (row) => row.account.name },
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
          rows={salary.payments}
          rowKey={(row) => row.id}
        />
      </Card>
    </div>
  );
}

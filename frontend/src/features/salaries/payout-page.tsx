"use client";

import { useTranslations } from "next-intl";
import { ActionBar, DocumentActions } from "@/components/shared/document-actions";
import { DocumentStatusBadge } from "@/components/shared/document-status-badge";
import { Facts } from "@/components/shared/facts";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { TextLink } from "@/components/shared/text-link";
import { Card } from "@/components/ui/card";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import { payoutsApi } from "./api";

export function PayoutPage({ id }: { id: string }) {
  const t = useTranslations("Salaries");
  const documentT = useTranslations("Documents");
  const employeesT = useTranslations("Employees");
  const suppliersT = useTranslations("SupplierPayments");
  const moneyT = useTranslations("Money");
  const methodT = useTranslations("PaymentMethods");
  const format = useFormatters();
  const { permissions } = useSession();
  const payout = payoutsApi.useOne(id);
  const act = payoutsApi.useAct(id);
  const { status, number } = payout.data ?? {};

  return (
    <>
      <PageHeader
        title={number ?? t("payment")}
        meta={status && <DocumentStatusBadge status={status} />}
        actions={
          status === "POSTED" &&
          permissions.includes("salaryPayments.reverse") && (
            <ActionBar>
              <DocumentActions
                act={act}
                actions={[
                  {
                    path: "reverse",
                    label: documentT("reverse"),
                    text: t("reversePaymentText"),
                    variant: "danger",
                    needsReason: true,
                  },
                ]}
              />
            </ActionBar>
          )
        }
      />
      <QueryState query={payout}>
        {(data) => (
          <Card title={documentT("details")}>
            <Facts
              items={[
                [employeesT("employee"), `${data.employee.name} (${data.employee.code})`],
                [
                  t("kind"),
                  data.salary ? (
                    <TextLink key="salary" href={`/salary-payments/${data.salary.id}`}>
                      {t("salaryOf", { month: format.monthYear(data.salary.month) })}
                    </TextLink>
                  ) : (
                    t("advance")
                  ),
                ],
                [documentT("date"), format.date(data.date)],
                [t("amount"), format.money(data.amount)],
                [moneyT("method"), methodT(data.method)],
                [suppliersT("account"), data.account.name],
                [moneyT("reference"), data.reference],
              ]}
            />
          </Card>
        )}
      </QueryState>
    </>
  );
}

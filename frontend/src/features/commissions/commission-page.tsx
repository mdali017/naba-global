"use client";

import { useTranslations } from "next-intl";
import { ActionBar, DocumentActions } from "@/components/shared/document-actions";
import { DocumentStatusBadge } from "@/components/shared/document-status-badge";
import { Facts } from "@/components/shared/facts";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { Card } from "@/components/ui/card";
import { TextField } from "@/components/ui/text-field";
import { useMoneyAccounts } from "@/features/money-accounts/api";
import { MoneyFields } from "@/features/money-accounts/money-fields";
import { useRuleValue } from "@/features/pricing/rule-dialog";
import { today } from "@/lib/dates";
import { textOf } from "@/lib/form";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import { type Commission, commissionsApi } from "./api";

export function CommissionPage({ id }: { id: string }) {
  const t = useTranslations("Commissions");
  const commission = commissionsApi.useOne(id);
  const { data } = commission;
  return (
    <>
      <PageHeader
        title={data?.number ?? t("commission")}
        meta={data && <DocumentStatusBadge status={data.status} />}
        actions={data && <Actions commission={data} />}
      />
      <QueryState query={commission}>{(row) => <Details commission={row} />}</QueryState>
    </>
  );
}

function Actions({ commission }: { commission: Commission }) {
  const t = useTranslations("Commissions");
  const documentT = useTranslations("Documents");
  const suppliersT = useTranslations("SupplierPayments");
  const { permissions } = useSession();
  const act = commissionsApi.useAct(commission.id);
  const { data: accounts } = useMoneyAccounts();
  const mayApprove = permissions.includes("pricingRules.approve");
  const { status } = commission;
  const isNegative = commission.amount.startsWith("-");

  return (
    <ActionBar>
      <DocumentActions
        act={act}
        actions={[
          status !== "REVERSED" &&
            mayApprove && {
              path: "reverse",
              label: documentT("reverse"),
              text: t("reverseText"),
              variant: "danger",
              needsReason: true,
            },
          status === "ACCRUED" &&
            permissions.includes("pricingRules.create") && {
              path: "review",
              label: t("review"),
              text: t("reviewText"),
            },
          status === "REVIEWED" &&
            mayApprove && {
              path: "approve",
              label: documentT("approve"),
              text: t("approveText"),
            },
          status === "APPROVED" &&
            mayApprove &&
            !isNegative &&
            accounts !== undefined && {
              path: "pay",
              label: t("pay"),
              text: t("payText"),
              variant: "secondary",
              fields: (
                <>
                  <TextField
                    label={documentT("date")}
                    name="date"
                    type="date"
                    max={today()}
                    defaultValue={today()}
                    required
                  />
                  <MoneyFields accounts={accounts} accountLabel={suppliersT("account")} />
                </>
              ),
              toBody: (form) => ({
                date: textOf(form, "date"),
                method: textOf(form, "method"),
                accountId: textOf(form, "accountId"),
              }),
            },
          status === "APPROVED" &&
            mayApprove && {
              path: "credit",
              label: t("credit"),
              text: t(isNegative ? "creditBackText" : "creditText"),
            },
        ]}
      />
    </ActionBar>
  );
}

function Details({ commission }: { commission: Commission }) {
  const t = useTranslations("Commissions");
  const pricingT = useTranslations("Pricing");
  const documentT = useTranslations("Documents");
  const salesT = useTranslations("Sales");
  const suppliersT = useTranslations("SupplierPayments");
  const format = useFormatters();
  const ruleValue = useRuleValue();
  const { rule, dealer, amount } = commission;
  return (
    <div className="space-y-4">
      {amount.startsWith("-") && <p className="text-sm text-muted">{t("negativeHint")}</p>}
      <Card title={documentT("details")}>
        <Facts
          items={[
            [salesT("dealer"), `${dealer.name} (${dealer.code})`],
            [t("rule"), `${rule.name} (${ruleValue(rule)})`],
            [pricingT("basis"), pricingT(`bases.${rule.basis}`)],
            [
              t("for"),
              commission.sourceLabel ??
                pricingT("fromTo", {
                  from: format.date(commission.periodFrom),
                  to: format.date(commission.periodTo),
                }),
            ],
            [t("basisAmount"), format.money(commission.basisAmount)],
            [pricingT("commission"), format.money(amount)],
            [t("settledOn"), commission.settledOn && format.date(commission.settledOn)],
            [suppliersT("account"), commission.account?.name],
          ]}
        />
      </Card>
    </div>
  );
}

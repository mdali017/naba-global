"use client";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { ActiveBadge } from "@/components/shared/active-badge";
import { type Column, DataTable } from "@/components/shared/data-table";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { TwoLines } from "@/components/shared/two-lines";
import { Button } from "@/components/ui/button";
import { SelectField } from "@/components/ui/select-field";
import { DealerSelect } from "@/features/dealers/dealer-select";
import { optionalOf, textOf } from "@/lib/form";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import {
  commissionBases,
  commissionPeriods,
  type CommissionRule,
  type CommissionRuleInput,
  useCommissionRules,
  useSalesSettings,
  useSaveCommissionRule,
} from "./api";
import { PricingTabs } from "./pricing-tabs";
import { RuleDialog, useRulePeriod, useRuleValue } from "./rule-dialog";
import { SwitchedOff } from "./switched-off";

export function CommissionRulesPage() {
  const t = useTranslations("Pricing");
  const salesT = useTranslations("Sales");
  const navT = useTranslations("Nav");
  const usersT = useTranslations("Users");
  const commonT = useTranslations("Common");
  const format = useFormatters();
  const ruleValue = useRuleValue();
  const rulePeriod = useRulePeriod();
  const editable = useSession().permissions.includes("pricingRules.create");
  const rules = useCommissionRules();
  const { data: settings } = useSalesSettings();
  const [dialog, setDialog] = useState<{ rule?: CommissionRule }>();

  const columns: Column<CommissionRule>[] = [
    {
      key: "name",
      header: usersT("name"),
      cell: (row) => (
        <TwoLines first={row.name} second={row.dealer?.name ?? salesT("allDealers")} />
      ),
    },
    {
      key: "value",
      header: t("commission"),
      cell: (row) => (
        <TwoLines
          first={ruleValue(row)}
          second={
            Number(row.minAmount) > 0 && t("fromAmount", { amount: format.money(row.minAmount) })
          }
        />
      ),
    },
    {
      key: "basis",
      header: t("basis"),
      cell: (row) => (
        <TwoLines first={t(`bases.${row.basis}`)} second={t(`periods.${row.period}`)} />
      ),
    },
    { key: "period", header: t("period"), cell: rulePeriod },
    {
      key: "status",
      header: usersT("status"),
      cell: (row) => <ActiveBadge active={row.isActive} />,
    },
  ];
  if (editable) {
    columns.push({
      key: "actions",
      header: usersT("actions"),
      align: "end",
      cell: (rule) => (
        <Button
          variant="secondary"
          aria-label={usersT("editUser", { name: rule.name })}
          onClick={() => setDialog({ rule })}
        >
          {commonT("edit")}
        </Button>
      ),
    });
  }

  return (
    <>
      <PageHeader
        title={navT("pricingRules")}
        actions={
          editable && (
            <Button onClick={() => setDialog({})}>
              <Plus aria-hidden className="size-4" />
              {t("addCommissionRule")}
            </Button>
          )
        }
      />
      <PricingTabs />
      {settings && !settings.commissionEnabled && <SwitchedOff text={t("commissionsOff")} />}
      <section
        aria-label={t("commissionRulesTab")}
        className="rounded-xl border border-border bg-surface p-4 sm:p-5"
      >
        <p className="mb-4 max-w-2xl text-sm text-muted">{t("commissionRulesHint")}</p>
        <QueryState query={rules}>
          {(rows) => (
            <DataTable
              caption={t("commissionRulesTab")}
              emptyText={t("noCommissionRules")}
              columns={columns}
              rows={rows}
              rowKey={(row) => row.id}
            />
          )}
        </QueryState>
      </section>
      {dialog && <CommissionRuleDialog rule={dialog.rule} onClose={() => setDialog(undefined)} />}
    </>
  );
}

function CommissionRuleDialog({ rule, onClose }: { rule?: CommissionRule; onClose: () => void }) {
  const t = useTranslations("Pricing");
  const salesT = useTranslations("Sales");
  const usersT = useTranslations("Users");
  const save = useSaveCommissionRule(rule?.id);
  return (
    <RuleDialog
      title={rule ? usersT("editUser", { name: rule.name }) : t("addCommissionRule")}
      rule={rule}
      amountHint={t("perPeriod")}
      minHint={t("targetHint")}
      save={save}
      onClose={onClose}
      onSave={(basics, form) =>
        save.mutate(
          {
            ...basics,
            dealerId: optionalOf(form, "dealerId"),
            period: textOf(form, "period") as CommissionRuleInput["period"],
            basis: textOf(form, "basis") as CommissionRuleInput["basis"],
          },
          { onSuccess: onClose },
        )
      }
    >
      <DealerSelect
        name="dealerId"
        current={rule?.dealer ?? undefined}
        defaultValue={rule?.dealer?.id ?? ""}
        hint={salesT("emptyForAll")}
        required={false}
      />
      <SelectField
        label={t("per")}
        name="period"
        defaultValue={rule?.period ?? "MONTH"}
        options={commissionPeriods.map((name) => ({ value: name, label: t(`periods.${name}`) }))}
      />
      <SelectField
        label={t("basis")}
        name="basis"
        defaultValue={rule?.basis ?? "NET_SALES"}
        options={commissionBases.map((name) => ({ value: name, label: t(`bases.${name}`) }))}
      />
    </RuleDialog>
  );
}

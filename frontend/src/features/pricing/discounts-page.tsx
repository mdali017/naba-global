"use client";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { ActiveBadge } from "@/components/shared/active-badge";
import { type Column, DataTable } from "@/components/shared/data-table";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { TwoLines } from "@/components/shared/two-lines";
import { AmountField } from "@/components/ui/amount-field";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { SelectField } from "@/components/ui/select-field";
import { DealerSelect } from "@/features/dealers/dealer-select";
import { MasterSelect } from "@/features/masters/master-select";
import { ItemSelect } from "@/features/products/item-select";
import { amountOf, optionalOf, toAmount, trimAmount } from "@/lib/form";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import {
  type DiscountRule,
  type DiscountRuleInput,
  discountTargets,
  useDiscountRules,
  useSaveDiscountRule,
  useSalesSettings,
} from "./api";
import { PricingTabs } from "./pricing-tabs";
import { RuleDialog, useRulePeriod, useRuleValue } from "./rule-dialog";
import { SwitchedOff } from "./switched-off";

export function DiscountsPage() {
  const t = useTranslations("Pricing");
  const navT = useTranslations("Nav");
  const usersT = useTranslations("Users");
  const commonT = useTranslations("Common");
  const format = useFormatters();
  const ruleValue = useRuleValue();
  const rulePeriod = useRulePeriod();
  const editable = useSession().permissions.includes("pricingRules.create");
  const rules = useDiscountRules();
  const { data: settings } = useSalesSettings();
  const [dialog, setDialog] = useState<{ rule?: DiscountRule }>();

  const columns: Column<DiscountRule>[] = [
    {
      key: "name",
      header: usersT("name"),
      cell: (row) => (
        <TwoLines
          first={row.name}
          second={
            [row.dealer?.name, row.item?.name, row.category?.name].filter(Boolean).join(", ") ||
            t(row.target === "LINE" ? "allItems" : "wholeOrder")
          }
        />
      ),
    },
    {
      key: "value",
      header: t("discount"),
      cell: (row) => (
        <TwoLines
          first={ruleValue(row)}
          second={
            Number(row.minAmount) > 0 && t("fromAmount", { amount: format.money(row.minAmount) })
          }
        />
      ),
    },
    { key: "period", header: t("period"), cell: rulePeriod },
    {
      key: "priority",
      header: t("priority"),
      cell: (row) => (
        <TwoLines first={format.number(row.priority)} second={row.stackable && t("combined")} />
      ),
    },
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
              {t("addDiscount")}
            </Button>
          )
        }
      />
      <PricingTabs />
      {settings && !settings.discountEnabled && <SwitchedOff text={t("discountsOff")} />}
      <section
        aria-label={t("discountsTab")}
        className="rounded-xl border border-border bg-surface p-4 sm:p-5"
      >
        <p className="mb-4 max-w-2xl text-sm text-muted">{t("discountsHint")}</p>
        <QueryState query={rules}>
          {(rows) => (
            <DataTable
              caption={t("discountsTab")}
              emptyText={t("noDiscounts")}
              columns={columns}
              rows={rows}
              rowKey={(row) => row.id}
            />
          )}
        </QueryState>
      </section>
      {dialog && <DiscountDialog rule={dialog.rule} onClose={() => setDialog(undefined)} />}
    </>
  );
}

const sellable = ["FINISHED_GOOD", "TRADING_GOOD"] as const;

function DiscountDialog({ rule, onClose }: { rule?: DiscountRule; onClose: () => void }) {
  const t = useTranslations("Pricing");
  const usersT = useTranslations("Users");
  const productsT = useTranslations("Products");
  const salesT = useTranslations("Sales");
  const save = useSaveDiscountRule(rule?.id);
  const [target, setTarget] = useState<DiscountRuleInput["target"]>(rule?.target ?? "LINE");
  const [itemId, setItemId] = useState(rule?.item?.id ?? "");
  const isLine = target === "LINE";

  return (
    <RuleDialog
      title={rule ? usersT("editUser", { name: rule.name }) : t("addDiscount")}
      rule={rule}
      amountHint={t(isLine ? "perUnit" : "perOrder")}
      minHint={t(isLine ? "minLineHint" : "minOrderHint")}
      save={save}
      onClose={onClose}
      onSave={(basics, form) =>
        save.mutate(
          {
            ...basics,
            target,
            itemId: isLine ? itemId || null : null,
            categoryId: isLine ? optionalOf(form, "categoryId") : null,
            dealerId: optionalOf(form, "dealerId"),
            maxAmount: Number(amountOf(form, "maxAmount")) > 0 ? amountOf(form, "maxAmount") : null,
            priority: Number(toAmount(String(form.get("priority")))) || 100,
            stackable: form.has("stackable"),
          },
          { onSuccess: onClose },
        )
      }
    >
      <SelectField
        label={t("target")}
        value={target}
        onChange={(event) => setTarget(event.target.value as DiscountRuleInput["target"])}
        options={discountTargets.map((name) => ({ value: name, label: t(`targets.${name}`) }))}
      />
      <DealerSelect
        name="dealerId"
        current={rule?.dealer ?? undefined}
        defaultValue={rule?.dealer?.id ?? ""}
        hint={salesT("emptyForAll")}
        required={false}
      />
      {isLine && (
        <>
          <ItemSelect
            types={sellable}
            current={rule?.item ?? undefined}
            value={itemId}
            onChange={(item) => setItemId(item?.id ?? "")}
            hint={salesT("emptyForAll")}
            required={false}
          />
          <MasterSelect
            kind="category"
            label={productsT("category")}
            name="categoryId"
            current={rule?.category}
          />
        </>
      )}
      <div className="grid grid-cols-2 items-start gap-4">
        <AmountField
          label={t("maxAmount")}
          hint={t("maxAmountHint")}
          name="maxAmount"
          defaultValue={trimAmount(rule?.maxAmount ?? "")}
        />
        <AmountField
          label={t("priority")}
          hint={t("priorityHint")}
          name="priority"
          pattern="[0-9০-৯]{1,3}"
          defaultValue={String(rule?.priority ?? 100)}
          required
        />
      </div>
      <Checkbox label={t("stackable")} name="stackable" defaultChecked={rule?.stackable} />
    </RuleDialog>
  );
}

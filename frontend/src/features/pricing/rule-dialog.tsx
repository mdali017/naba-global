"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, type SubmitEvent, useState } from "react";
import { ActiveField } from "@/components/shared/active-field";
import { Alert } from "@/components/ui/alert";
import { AmountField } from "@/components/ui/amount-field";
import { Button } from "@/components/ui/button";
import { FormActions, Modal } from "@/components/ui/modal";
import { SelectField } from "@/components/ui/select-field";
import { TextField } from "@/components/ui/text-field";
import { today } from "@/lib/dates";
import { amountOf, optionalOf, textOf, trimAmount } from "@/lib/form";
import type { AmountText } from "@/lib/formatters";
import { useApiErrorText } from "@/lib/use-api-error-text";
import { useFormatters } from "@/lib/use-formatters";
import type { ValueKind } from "./api";

type Rule = {
  name: string;
  kind: ValueKind;
  value: string;
  minAmount: string;
  startsOn: string;
  endsOn: string | null;
  isActive: boolean;
};

type RuleDialogProps = {
  title: string;
  rule?: Rule;
  /** What an amount is counted for, such as "for each unit". */
  amountHint: string;
  minHint: string;
  save: { isPending: boolean; error: Error | null };
  onSave: (basics: Rule, form: FormData) => void;
  onClose: () => void;
  /** The fields that only this kind of rule has. */
  children: ReactNode;
};

/** The form that discount and commission rules share: how much, from when, and for how much. */
export function RuleDialog(props: RuleDialogProps) {
  const { title, rule, amountHint, minHint, save, onSave, onClose, children } = props;
  const t = useTranslations("Pricing");
  const commonT = useTranslations("Common");
  const usersT = useTranslations("Users");
  const errorText = useApiErrorText();
  const [kind, setKind] = useState<ValueKind>(rule?.kind ?? "PERCENT");

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    onSave(
      {
        name: textOf(form, "name"),
        kind,
        value: amountOf(form, "value"),
        minAmount: amountOf(form, "minAmount"),
        startsOn: textOf(form, "startsOn"),
        endsOn: optionalOf(form, "endsOn"),
        isActive: !rule || form.has("isActive"),
      },
      form,
    );
  }

  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <TextField
          label={usersT("name")}
          name="name"
          defaultValue={rule?.name}
          minLength={2}
          maxLength={100}
          autoComplete="off"
          required
        />
        {children}
        <div className="grid grid-cols-2 items-start gap-4">
          <SelectField
            label={t("kind")}
            value={kind}
            onChange={(event) => setKind(event.target.value as ValueKind)}
            options={[
              { value: "PERCENT", label: t("kinds.PERCENT") },
              { value: "AMOUNT", label: t("kinds.AMOUNT") },
            ]}
          />
          <AmountField
            label={t(kind === "PERCENT" ? "percent" : "amount")}
            hint={kind === "AMOUNT" ? amountHint : undefined}
            name="value"
            defaultValue={trimAmount(rule?.value ?? "")}
            required
          />
          <TextField
            label={t("startsOn")}
            name="startsOn"
            type="date"
            defaultValue={rule?.startsOn ?? today()}
            required
          />
          <TextField
            label={t("endsOn")}
            hint={t("endsOnHint")}
            name="endsOn"
            type="date"
            defaultValue={rule?.endsOn ?? ""}
          />
        </div>
        <AmountField
          label={t("minAmount")}
          hint={minHint}
          name="minAmount"
          defaultValue={trimAmount(rule?.minAmount ?? "").replace(/^0$/, "")}
        />
        {rule && <ActiveField active={rule.isActive} />}
        {save.error && <Alert>{errorText(save.error)}</Alert>}
        <FormActions>
          <Button variant="secondary" onClick={onClose}>
            {commonT("cancel")}
          </Button>
          <Button type="submit" disabled={save.isPending}>
            {commonT(save.isPending ? "saving" : "save")}
          </Button>
        </FormActions>
      </form>
    </Modal>
  );
}

/** Such as "10%" or "৳500.00". */
export function useRuleValue() {
  const format = useFormatters();
  return ({ kind, value }: { kind: ValueKind; value: AmountText }) =>
    kind === "PERCENT" ? `${format.number(value)}%` : format.money(value);
}

/** The days a rule counts, with an open end when it has none. */
export function useRulePeriod() {
  const t = useTranslations("Pricing");
  const format = useFormatters();
  return ({ startsOn, endsOn }: { startsOn: string; endsOn: string | null }) =>
    endsOn
      ? t("fromTo", { from: format.date(startsOn), to: format.date(endsOn) })
      : t("fromOn", { from: format.date(startsOn) });
}

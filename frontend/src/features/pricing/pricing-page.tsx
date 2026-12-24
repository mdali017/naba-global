"use client";

import { useTranslations } from "next-intl";
import { type SubmitEvent, useState } from "react";
import { type Column, DataTable } from "@/components/shared/data-table";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { Alert } from "@/components/ui/alert";
import { AmountField } from "@/components/ui/amount-field";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { FormActions, Modal } from "@/components/ui/modal";
import { TextField } from "@/components/ui/text-field";
import { today } from "@/lib/dates";
import { amountOf, optionalOf, textOf, trimAmount } from "@/lib/form";
import { useSession } from "@/lib/session-context";
import { useApiErrorText } from "@/lib/use-api-error-text";
import { useFormatters } from "@/lib/use-formatters";
import {
  type SalesSettings,
  type TaxRate,
  useAddTaxRate,
  useRemoveTaxRate,
  useSalesSettings,
  useSaveSalesSettings,
  useTaxRates,
} from "./api";
import { PricingTabs } from "./pricing-tabs";

export function PricingPage() {
  const navT = useTranslations("Nav");
  const settings = useSalesSettings();
  return (
    <>
      <PageHeader title={navT("pricingRules")} />
      <PricingTabs />
      <div className="space-y-4">
        <QueryState query={settings}>{(data) => <SettingsForm settings={data} />}</QueryState>
        <TaxRates />
      </div>
    </>
  );
}

/** What the owner has to decide. Everything here is off until it is switched on. */
function SettingsForm({ settings }: { settings: SalesSettings }) {
  const t = useTranslations("Pricing");
  const commonT = useTranslations("Common");
  const errorText = useApiErrorText();
  const editable = useSession().permissions.includes("pricingRules.create");
  const save = useSaveSalesSettings();

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    save.mutate({
      vatEnabled: form.has("vatEnabled"),
      pricesIncludeVat: form.has("pricesIncludeVat"),
      discountEnabled: form.has("discountEnabled"),
      maxDiscount: amountOf(form, "maxDiscount"),
      commissionEnabled: form.has("commissionEnabled"),
      blockOverdue: form.has("blockOverdue"),
    });
  }
  const option = (name: Exclude<keyof SalesSettings, "maxDiscount">, hint?: string) => (
    <div>
      <Checkbox label={t(name)} name={name} defaultChecked={settings[name]} />
      {hint && <p className="text-sm text-muted">{hint}</p>}
    </div>
  );

  return (
    <Card title={t("settingsTitle")}>
      <form onSubmit={submit} onChange={() => save.reset()} className="space-y-4">
        <fieldset disabled={!editable} className="grid min-w-0 gap-x-8 gap-y-4 md:grid-cols-2">
          {option("vatEnabled", t("vatHint"))}
          {option("pricesIncludeVat")}
          {option("discountEnabled")}
          <AmountField
            label={t("maxDiscount")}
            hint={t("maxDiscountHint")}
            name="maxDiscount"
            defaultValue={trimAmount(settings.maxDiscount)}
            required
          />
          {option("commissionEnabled")}
          {option("blockOverdue", t("blockOverdueHint"))}
        </fieldset>
        {save.isError && <Alert>{errorText(save.error)}</Alert>}
        {save.isSuccess && (
          <p role="status" className="text-sm text-success">
            {commonT("saved")}
          </p>
        )}
        {editable && (
          <FormActions>
            <Button type="submit" disabled={save.isPending}>
              {commonT(save.isPending ? "saving" : "save")}
            </Button>
          </FormActions>
        )}
      </form>
    </Card>
  );
}

function TaxRates() {
  const t = useTranslations("Pricing");
  const commonT = useTranslations("Common");
  const usersT = useTranslations("Users");
  const format = useFormatters();
  const editable = useSession().permissions.includes("pricingRules.create");
  const rates = useTaxRates();
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<TaxRate>();

  const columns: Column<TaxRate>[] = [
    { key: "code", header: commonT("code"), cell: (row) => row.code },
    { key: "name", header: usersT("name"), cell: (row) => row.name },
    { key: "hs", header: t("hsCode"), cell: (row) => row.hsCode ?? "–" },
    { key: "from", header: t("effectiveFrom"), cell: (row) => format.date(row.effectiveFrom) },
    {
      key: "rate",
      header: t("rate"),
      align: "end",
      cell: (row) => `${format.number(row.rate)}%`,
    },
  ];
  if (editable) {
    columns.push({
      key: "actions",
      header: usersT("actions"),
      align: "end",
      cell: (row) => (
        <Button
          variant="danger"
          aria-label={t("removeRate", { name: row.name })}
          onClick={() => setRemoving(row)}
        >
          {commonT("delete")}
        </Button>
      ),
    });
  }

  return (
    <Card title={t("taxRates")}>
      <p className="mb-4 max-w-2xl text-sm text-muted">{t("taxRatesHint")}</p>
      <QueryState query={rates}>
        {(rows) => (
          <DataTable
            caption={t("taxRates")}
            emptyText={t("noRates")}
            columns={columns}
            rows={rows}
            rowKey={(row) => row.id}
          />
        )}
      </QueryState>
      {editable && (
        <Button variant="secondary" className="mt-4" onClick={() => setAdding(true)}>
          {t("addRate")}
        </Button>
      )}
      {adding && <RateDialog onClose={() => setAdding(false)} />}
      {removing && <RemoveRate rate={removing} onClose={() => setRemoving(undefined)} />}
    </Card>
  );
}

function RateDialog({ onClose }: { onClose: () => void }) {
  const t = useTranslations("Pricing");
  const commonT = useTranslations("Common");
  const usersT = useTranslations("Users");
  const errorText = useApiErrorText();
  const add = useAddTaxRate();

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    add.mutate(
      {
        code: textOf(form, "code"),
        name: textOf(form, "name"),
        hsCode: optionalOf(form, "hsCode"),
        rate: amountOf(form, "rate"),
        effectiveFrom: textOf(form, "effectiveFrom"),
      },
      { onSuccess: onClose },
    );
  }

  return (
    <Modal title={t("addRate")} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <TextField
          label={commonT("code")}
          hint={t("codeHint")}
          name="code"
          maxLength={30}
          autoComplete="off"
          required
        />
        <TextField
          label={usersT("name")}
          name="name"
          minLength={2}
          maxLength={100}
          autoComplete="off"
          required
        />
        <TextField label={t("hsCode")} name="hsCode" maxLength={30} autoComplete="off" />
        <AmountField label={t("rate")} name="rate" required />
        <TextField
          label={t("effectiveFrom")}
          name="effectiveFrom"
          type="date"
          defaultValue={today()}
          required
        />
        {add.isError && <Alert>{errorText(add.error)}</Alert>}
        <FormActions>
          <Button variant="secondary" onClick={onClose}>
            {commonT("cancel")}
          </Button>
          <Button type="submit" disabled={add.isPending}>
            {commonT(add.isPending ? "saving" : "save")}
          </Button>
        </FormActions>
      </form>
    </Modal>
  );
}

function RemoveRate({ rate, onClose }: { rate: TaxRate; onClose: () => void }) {
  const t = useTranslations("Pricing");
  const commonT = useTranslations("Common");
  const errorText = useApiErrorText();
  const remove = useRemoveTaxRate();
  return (
    <Modal title={commonT("deleteTitle", { name: rate.name })} onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm">{t("removeRateText")}</p>
        {remove.isError && <Alert>{errorText(remove.error)}</Alert>}
        <FormActions>
          <Button variant="secondary" onClick={onClose}>
            {commonT("cancel")}
          </Button>
          <Button
            variant="danger"
            disabled={remove.isPending}
            onClick={() => remove.mutate(rate.id, { onSuccess: onClose })}
          >
            {commonT("delete")}
          </Button>
        </FormActions>
      </div>
    </Modal>
  );
}

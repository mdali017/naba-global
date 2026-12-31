"use client";

import { ChevronDown } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { ActiveField } from "@/components/shared/active-field";
import { useBalanceText } from "@/components/shared/balance";
import { ActionBar } from "@/components/shared/document-actions";
import { useLeave } from "@/components/shared/form-dialog";
import { OpeningBalance, OpeningFields, readOpening } from "@/components/shared/opening-balance";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { RecordForm } from "@/components/shared/record-form";
import { StatCard } from "@/components/shared/stat-card";
import { AmountField } from "@/components/ui/amount-field";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SelectField } from "@/components/ui/select-field";
import { TextAreaField } from "@/components/ui/text-area-field";
import { TextField } from "@/components/ui/text-field";
import { MasterSelect } from "@/features/masters/master-select";
import { amountOf, optionalOf, textOf } from "@/lib/form";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import {
  type CreditMode,
  creditModes,
  type DealerDetail,
  dealersApi,
  type Division,
  useExecutives,
  usePlaces,
} from "./api";

export function NewDealerPage() {
  const t = useTranslations("Dealers");
  const places = usePlaces();
  return (
    <>
      <PageHeader title={t("add")} />
      <QueryState query={places}>{(data) => <DealerForm places={data} />}</QueryState>
    </>
  );
}

export function DealerPage({ id }: { id: string }) {
  const t = useTranslations("Dealers");
  const openingT = useTranslations("Opening");
  const creditT = useTranslations("CreditModes");
  const format = useFormatters();
  const balanceText = useBalanceText("dealers");
  const duesT = useTranslations("Dues");
  const { permissions } = useSession();
  const mayPost = permissions.includes("accounts.post");
  const dealer = dealersApi.useOne(id);
  const places = usePlaces();

  return (
    <>
      <PageHeader
        title={dealer.data?.name ?? t("dealer")}
        actions={
          dealer.data && (
            <ActionBar>
              {mayPost && (
                <OpeningBalance party="dealers" id={id} opening={dealer.data.opening} />
              )}
              {permissions.includes("payments.view") && (
                <ButtonLink variant="secondary" href={`/payments/dues/${id}`}>
                  {duesT("account")}
                </ButtonLink>
              )}
            </ActionBar>
          )
        }
      />
      <QueryState query={dealer}>
        {(data) => {
          const balance = balanceText(data.balance);
          const opening = data.opening && balanceText(data.opening.amount);
          return (
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-3">
                <StatCard label={balance.label} value={balance.amount} />
                <StatCard
                  label={openingT("title")}
                  value={opening?.amount ?? "–"}
                  note={data.opening && `${opening?.label}, ${format.date(data.opening.date)}`}
                />
                <StatCard
                  label={t("credit")}
                  value={
                    data.creditMode === "LIMITED"
                      ? format.money(data.creditLimit)
                      : creditT(data.creditMode)
                  }
                />
              </div>
              <DealerRecords id={id} />
              <QueryState query={places}>
                {(list) => <DealerForm key={data.id} dealer={data} places={list} />}
              </QueryState>
            </div>
          );
        }}
      </QueryState>
    </>
  );
}

const records = [
  { label: "orders", href: "/orders" },
  { label: "invoices", href: "/invoices" },
  { label: "returns", href: "/returns" },
  { label: "payments", href: "/payments" },
  { label: "pricingRules", href: "/pricing-rules/commissions" },
] as const;

/** Links to the lists of everything this dealer has, for those this person may open. */
function DealerRecords({ id }: { id: string }) {
  const t = useTranslations("Dealers");
  const navT = useTranslations("Nav");
  const pricingT = useTranslations("Pricing");
  const { permissions } = useSession();
  const visible = records.filter(({ label }) => permissions.includes(`${label}.view`));
  if (visible.length === 0) return null;
  return (
    <Card title={t("records")}>
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        {visible.map(({ label, href }) => (
          <ButtonLink key={href} variant="secondary" href={`${href}?dealerId=${id}`}>
            {label === "pricingRules" ? pricingT("commissionsTab") : navT(label)}
          </ButtonLink>
        ))}
      </div>
    </Card>
  );
}

export function DealerForm({ dealer, places }: { dealer?: DealerDetail; places: Division[] }) {
  const t = useTranslations("Dealers");
  const commonT = useTranslations("Common");
  const openingT = useTranslations("Opening");
  const creditT = useTranslations("CreditModes");
  const locale = useLocale();
  const leave = useLeave("/dealers");
  const { permissions } = useSession();
  const editable = permissions.includes("dealers.create");
  const mayPost = permissions.includes("accounts.post");
  const save = dealersApi.useSave(dealer?.id);
  const remove = dealersApi.useRemove();
  const { data: executives = [] } = useExecutives();
  const [division, setDivision] = useState(dealer?.division ?? "");
  const [creditMode, setCreditMode] = useState<CreditMode>(dealer?.creditMode ?? "LIMITED");
  const hasMoreDetails = Boolean(
    dealer &&
      (dealer.email ||
        dealer.bin ||
        dealer.tin ||
        dealer.billingAddress ||
        dealer.deliveryAddress ||
        dealer.salesExecutive ||
        dealer.territory ||
        dealer.priceList ||
        dealer.creditMode !== "LIMITED" ||
        Number(dealer.creditLimit) > 0 ||
        dealer.creditDays > 0),
  );
  const [moreOpen, setMoreOpen] = useState(hasMoreDetails);
  const districts = places.find(({ code }) => code === division)?.districts ?? [];
  const current = dealer?.salesExecutive;

  function submit(form: FormData) {
    const opening = !dealer && mayPost ? readOpening(form) : null;
    save.mutate(
      {
        code: optionalOf(form, "code"),
        name: textOf(form, "name"),
        contactPerson: optionalOf(form, "contactPerson"),
        mobile: optionalOf(form, "mobile"),
        email: optionalOf(form, "email"),
        billingAddress: optionalOf(form, "billingAddress"),
        deliveryAddress: optionalOf(form, "deliveryAddress"),
        division: optionalOf(form, "division"),
        district: optionalOf(form, "district"),
        area: optionalOf(form, "area"),
        territoryId: optionalOf(form, "territoryId"),
        bin: optionalOf(form, "bin"),
        tin: optionalOf(form, "tin"),
        salesExecutiveId: optionalOf(form, "salesExecutiveId"),
        priceListId: optionalOf(form, "priceListId"),
        creditMode,
        creditLimit: amountOf(form, "creditLimit"),
        creditDays: Number(amountOf(form, "creditDays")),
        isActive: !dealer || form.has("isActive"),
        ...(opening && { openingBalance: opening.amount, openingDate: opening.date }),
      },
      { onSuccess: leave },
    );
  }

  return (
    <RecordForm
      listHref="/dealers"
      editable={editable}
      save={save}
      onSave={submit}
      remove={
        dealer && {
          ...remove,
          name: dealer.name,
          onConfirm: (done) => remove.mutate(dealer.id, { onSuccess: done }),
        }
      }
    >
      <Card title={t("details")}>
        <div className="grid gap-4 md:grid-cols-2">
          <TextField
            label={t("name")}
            name="name"
            defaultValue={dealer?.name}
            minLength={2}
            maxLength={150}
            autoComplete="off"
            required
            className="md:col-span-2"
          />
          <TextField
            label={t("contactPerson")}
            name="contactPerson"
            defaultValue={dealer?.contactPerson ?? ""}
            maxLength={100}
            autoComplete="off"
          />
          <TextField
            label={t("mobile")}
            name="mobile"
            type="tel"
            defaultValue={dealer?.mobile ?? ""}
            maxLength={40}
            autoComplete="off"
          />
        </div>
        {dealer && (
          <div className="mt-4">
            <ActiveField active={dealer.isActive} />
          </div>
        )}

        <div className="mt-5 border-t border-border pt-4">
          <h2 className="mb-3 font-semibold">{t("place")}</h2>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            <SelectField
              label={t("division")}
              name="division"
              value={division}
              onChange={(event) => setDivision(event.target.value)}
              options={[
                { value: "", label: "–" },
                ...places.map((place) => ({ value: place.code, label: place[locale] })),
              ]}
            />
            <SelectField
              // A new division starts without a district.
              key={division}
              label={t("district")}
              name="district"
              defaultValue={division === dealer?.division ? (dealer.district ?? "") : ""}
              options={[
                { value: "", label: "–" },
                ...districts.map((place) => ({ value: place.code, label: place[locale] })),
              ]}
            />
            <TextField label={t("area")} name="area" defaultValue={dealer?.area ?? ""} maxLength={100} />
          </div>
        </div>
      </Card>

      <details
        open={moreOpen}
        onToggle={(event) => setMoreOpen(event.currentTarget.open)}
        className="group min-w-0 rounded-xl border border-border bg-surface"
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-4 py-3 select-none hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-primary sm:px-5 [&::-webkit-details-marker]:hidden">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
            <span className="font-semibold">{t("moreDetails")}</span>
            <span className="text-sm text-muted">{t("moreDetailsHint")}</span>
          </div>
          <ChevronDown
            aria-hidden
            className="size-5 shrink-0 text-muted transition-transform group-open:rotate-180"
          />
        </summary>
        <div className="space-y-6 border-t border-border p-4 sm:p-5">
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <TextField
              label={commonT("code")}
              hint={dealer ? undefined : commonT("codeHint")}
              name="code"
              defaultValue={dealer?.code}
              maxLength={30}
              autoComplete="off"
            />
            <TextField label={t("email")} name="email" type="email" defaultValue={dealer?.email ?? ""} maxLength={254} autoComplete="off" />
            <TextField label={t("bin")} name="bin" inputMode="numeric" defaultValue={dealer?.bin ?? ""} maxLength={30} />
            <TextField label={t("tin")} name="tin" inputMode="numeric" defaultValue={dealer?.tin ?? ""} maxLength={30} />
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <TextAreaField label={t("billingAddress")} name="billingAddress" defaultValue={dealer?.billingAddress ?? ""} maxLength={500} />
            <TextAreaField label={t("deliveryAddress")} hint={t("deliveryHint")} name="deliveryAddress" defaultValue={dealer?.deliveryAddress ?? ""} maxLength={500} />
          </div>

          <div className="border-t border-border pt-4">
            <h3 className="mb-3 text-sm font-semibold">{t("salesTerms")}</h3>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              <SelectField
                label={t("salesExecutive")}
                name="salesExecutiveId"
                defaultValue={current?.id ?? ""}
                options={[
                  { value: "", label: "–" },
                  ...(current ? [{ value: current.id, label: current.name }] : []),
                  ...executives
                    .filter(({ id }) => id !== current?.id)
                    .map(({ id, name }) => ({ value: id, label: name })),
                ]}
              />
              <MasterSelect kind="territory" label={t("territory")} name="territoryId" current={dealer?.territory} />
              <MasterSelect
                kind="price_list"
                label={t("priceList")}
                name="priceListId"
                current={dealer?.priceList}
                emptyLabel={t("normalPrice")}
              />
              <SelectField
                label={t("credit")}
                value={creditMode}
                onChange={(event) => setCreditMode(event.target.value as CreditMode)}
                options={creditModes.map((mode) => ({ value: mode, label: creditT(mode) }))}
              />
              {creditMode === "LIMITED" && (
                <AmountField
                  label={t("creditLimit")}
                  hint={t("creditLimitHint")}
                  name="creditLimit"
                  defaultValue={dealer?.creditLimit}
                />
              )}
              {creditMode !== "CASH_ONLY" && (
                <AmountField
                  label={t("creditDays")}
                  name="creditDays"
                  decimals={0}
                  pattern="[0-9০-৯]{1,4}"
                  defaultValue={dealer?.creditDays}
                />
              )}
            </div>
          </div>

          {!dealer && mayPost && (
            <div className="border-t border-border pt-4">
              <h3 className="mb-3 text-sm font-semibold">{openingT("title")}</h3>
              <div className="grid gap-4 md:grid-cols-3">
                <OpeningFields party="dealers" />
              </div>
            </div>
          )}
        </div>
      </details>
    </RecordForm>
  );
}

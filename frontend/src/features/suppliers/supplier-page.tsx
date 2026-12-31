"use client";

import { useTranslations } from "next-intl";
import { ActiveField } from "@/components/shared/active-field";
import { useBalanceText } from "@/components/shared/balance";
import { useLeave } from "@/components/shared/form-dialog";
import { OpeningBalance, OpeningFields, readOpening } from "@/components/shared/opening-balance";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { RecordForm } from "@/components/shared/record-form";
import { StatCard } from "@/components/shared/stat-card";
import { AmountField } from "@/components/ui/amount-field";
import { Card } from "@/components/ui/card";
import { TextAreaField } from "@/components/ui/text-area-field";
import { TextField } from "@/components/ui/text-field";
import { amountOf, optionalOf, textOf } from "@/lib/form";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import { type SupplierDetail, suppliersApi } from "./api";

export function NewSupplierPage() {
  const t = useTranslations("Suppliers");
  return (
    <>
      <PageHeader title={t("add")} />
      <SupplierForm />
    </>
  );
}

export function SupplierPage({ id }: { id: string }) {
  const t = useTranslations("Suppliers");
  const openingT = useTranslations("Opening");
  const format = useFormatters();
  const balanceText = useBalanceText("suppliers");
  const mayPost = useSession().permissions.includes("accounts.post");
  const supplier = suppliersApi.useOne(id);

  return (
    <>
      <PageHeader
        title={supplier.data?.name ?? t("supplier")}
        actions={
          supplier.data &&
          mayPost && <OpeningBalance party="suppliers" id={id} opening={supplier.data.opening} />
        }
      />
      <QueryState query={supplier}>
        {(data) => {
          const balance = balanceText(data.balance);
          const opening = data.opening && balanceText(data.opening.amount);
          return (
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <StatCard label={balance.label} value={balance.amount} />
                <StatCard
                  label={openingT("title")}
                  value={opening?.amount ?? "–"}
                  note={data.opening && `${opening?.label}, ${format.date(data.opening.date)}`}
                />
              </div>
              <SupplierForm key={data.id} supplier={data} />
            </div>
          );
        }}
      </QueryState>
    </>
  );
}

export function SupplierForm({ supplier }: { supplier?: SupplierDetail }) {
  const t = useTranslations("Suppliers");
  const dealersT = useTranslations("Dealers");
  const usersT = useTranslations("Users");
  const commonT = useTranslations("Common");
  const openingT = useTranslations("Opening");
  const leave = useLeave("/suppliers");
  const { permissions } = useSession();
  const mayPost = permissions.includes("accounts.post");
  const save = suppliersApi.useSave(supplier?.id);
  const remove = suppliersApi.useRemove();

  function submit(form: FormData) {
    const opening = !supplier && mayPost ? readOpening(form) : null;
    save.mutate(
      {
        code: optionalOf(form, "code"),
        name: textOf(form, "name"),
        contactPerson: optionalOf(form, "contactPerson"),
        mobile: optionalOf(form, "mobile"),
        email: optionalOf(form, "email"),
        address: optionalOf(form, "address"),
        bin: optionalOf(form, "bin"),
        paymentDays: Number(amountOf(form, "paymentDays")),
        bankDetails: optionalOf(form, "bankDetails"),
        isActive: !supplier || form.has("isActive"),
        ...(opening && { openingBalance: opening.amount, openingDate: opening.date }),
      },
      { onSuccess: leave },
    );
  }

  return (
    <RecordForm
      listHref="/suppliers"
      editable={permissions.includes("suppliers.create")}
      save={save}
      onSave={submit}
      remove={
        supplier && {
          ...remove,
          name: supplier.name,
          onConfirm: (done) => remove.mutate(supplier.id, { onSuccess: done }),
        }
      }
    >
      <Card title={dealersT("details")}>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <TextField
            label={commonT("code")}
            hint={supplier ? undefined : commonT("codeHint")}
            name="code"
            defaultValue={supplier?.code}
            maxLength={30}
            autoComplete="off"
          />
          <TextField
            label={usersT("name")}
            name="name"
            defaultValue={supplier?.name}
            minLength={2}
            maxLength={150}
            autoComplete="off"
            required
            className="xl:col-span-2"
          />
          <TextField label={dealersT("contactPerson")} name="contactPerson" defaultValue={supplier?.contactPerson ?? ""} maxLength={100} autoComplete="off" />
          <TextField label={dealersT("mobile")} name="mobile" type="tel" defaultValue={supplier?.mobile ?? ""} maxLength={40} autoComplete="off" />
          <TextField label={dealersT("email")} name="email" type="email" defaultValue={supplier?.email ?? ""} maxLength={254} autoComplete="off" />
          <TextField label={dealersT("bin")} name="bin" inputMode="numeric" defaultValue={supplier?.bin ?? ""} maxLength={30} />
          <AmountField
            label={t("paymentDays")}
            hint={t("paymentDaysHint")}
            name="paymentDays"
            pattern="[0-9০-৯]{1,4}"
            defaultValue={supplier?.paymentDays}
          />
          <TextAreaField label={t("address")} name="address" defaultValue={supplier?.address ?? ""} maxLength={500} className="md:col-span-2 xl:col-span-1" />
          <TextAreaField label={t("bankDetails")} name="bankDetails" defaultValue={supplier?.bankDetails ?? ""} maxLength={500} className="md:col-span-2" />
        </div>
        {supplier && (
          <div className="mt-4">
            <ActiveField active={supplier.isActive} />
          </div>
        )}
      </Card>
      {!supplier && mayPost && (
        <Card title={openingT("title")}>
          <div className="grid gap-4 md:grid-cols-3">
            <OpeningFields party="suppliers" />
          </div>
        </Card>
      )}
    </RecordForm>
  );
}

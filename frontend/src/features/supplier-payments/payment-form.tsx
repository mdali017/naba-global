"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { RecordForm } from "@/components/shared/record-form";
import { AmountField } from "@/components/ui/amount-field";
import { Card } from "@/components/ui/card";
import { SelectField } from "@/components/ui/select-field";
import { TextAreaField } from "@/components/ui/text-area-field";
import { TextField } from "@/components/ui/text-field";
import { type MoneyAccount, useMoneyAccounts } from "@/features/money-accounts/api";
import { useOpenItems } from "@/features/supplier-bills/api";
import { SupplierSelect } from "@/features/suppliers/supplier-select";
import { today } from "@/lib/dates";
import { amountOf, optionalOf, textOf } from "@/lib/form";
import { moneyText, sum } from "@/lib/math";
import { useNewId } from "@/lib/new-id";
import { useFormatters } from "@/lib/use-formatters";
import {
  type PaymentInput,
  type PaymentMethod,
  paymentMethodNames,
  paymentMethods,
  type SupplierPaymentDetail,
  supplierPaymentsApi,
} from "./api";

export function NewPaymentPage() {
  const t = useTranslations("SupplierPayments");
  const router = useRouter();
  const id = useNewId();
  const create = supplierPaymentsApi.useCreate();
  return (
    <>
      <PageHeader title={t("add")} />
      <PaymentForm
        backHref="/supplier-payments"
        save={create}
        onSave={(input) =>
          create.mutate(
            { ...input, id },
            { onSuccess: () => router.push(`/supplier-payments/${id}`) },
          )
        }
      />
    </>
  );
}

export function EditPaymentPage({ id }: { id: string }) {
  const t = useTranslations("Documents");
  const router = useRouter();
  const payment = supplierPaymentsApi.useOne(id);
  const update = supplierPaymentsApi.useUpdate(id);
  const href = `/supplier-payments/${id}`;
  return (
    <>
      <PageHeader title={t("editNumber", { number: payment.data?.number ?? "" })} />
      <QueryState query={payment}>
        {(data) => (
          <PaymentForm
            payment={data}
            backHref={href}
            save={update}
            onSave={(input) => update.mutate(input, { onSuccess: () => router.push(href) })}
          />
        )}
      </QueryState>
    </>
  );
}

type PaymentFormProps = {
  payment?: SupplierPaymentDetail;
  backHref: string;
  save: { isPending: boolean; error: Error | null };
  onSave: (input: PaymentInput) => void;
};

/** The form needs the accounts from the start, because the first fitting one is chosen for you. */
function PaymentForm(props: PaymentFormProps) {
  const accounts = useMoneyAccounts();
  return (
    <QueryState query={accounts}>{(data) => <Fields {...props} accounts={data} />}</QueryState>
  );
}

function Fields(props: PaymentFormProps & { accounts: MoneyAccount[] }) {
  const { payment, backHref, save, onSave, accounts } = props;
  const t = useTranslations("SupplierPayments");
  const documentT = useTranslations("Documents");
  const methodT = useTranslations("PaymentMethods");
  const format = useFormatters();
  const params = useSearchParams();
  const [supplierId, setSupplierId] = useState(
    payment?.supplier.id ?? params.get("supplier") ?? "",
  );
  const [method, setMethod] = useState<PaymentMethod>(payment?.method ?? "CASH");
  const { data: openItems } = useOpenItems(supplierId);
  const fitting = accounts.filter(
    (account) =>
      account.kind === paymentMethods[method] &&
      (account.isActive || account.id === payment?.account.id),
  );

  function submit(form: FormData) {
    onSave({
      supplierId,
      date: textOf(form, "date"),
      amount: amountOf(form, "amount"),
      method,
      accountId: textOf(form, "accountId"),
      reference: optionalOf(form, "reference"),
      note: optionalOf(form, "note"),
    });
  }

  return (
    <RecordForm listHref={backHref} editable save={save} onSave={submit}>
      <Card title={documentT("details")}>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <SupplierSelect
            current={payment?.supplier}
            value={supplierId}
            onChange={(event) => setSupplierId(event.target.value)}
            hint={
              openItems &&
              t("openNow", {
                amount: format.money(moneyText(sum(openItems.map((item) => item.open)))),
              })
            }
          />
          <TextField
            label={documentT("date")}
            name="date"
            type="date"
            max={today()}
            defaultValue={payment?.date ?? today()}
            required
          />
          <AmountField
            label={t("amount")}
            name="amount"
            defaultValue={payment?.amount ?? params.get("amount") ?? ""}
            required
          />
          <SelectField
            label={t("method")}
            value={method}
            onChange={(event) => setMethod(event.target.value as PaymentMethod)}
            options={paymentMethodNames.map((name) => ({ value: name, label: methodT(name) }))}
          />
          <SelectField
            // Another method has other accounts, so the choice starts again.
            key={paymentMethods[method]}
            label={t("account")}
            hint={fitting.length === 0 ? t("noAccount") : undefined}
            name="accountId"
            defaultValue={
              fitting.some((account) => account.id === payment?.account.id)
                ? payment?.account.id
                : fitting[0]?.id
            }
            options={fitting.map(({ id, name }) => ({ value: id, label: name }))}
            required
          />
          <TextField
            label={t(method === "CHEQUE" ? "chequeNumber" : "reference")}
            name="reference"
            maxLength={100}
            autoComplete="off"
            defaultValue={payment?.reference ?? ""}
          />
          <TextAreaField
            label={documentT("note")}
            name="note"
            rows={2}
            maxLength={1000}
            defaultValue={payment?.note ?? ""}
            className="md:col-span-2 xl:col-span-3"
          />
        </div>
      </Card>
    </RecordForm>
  );
}

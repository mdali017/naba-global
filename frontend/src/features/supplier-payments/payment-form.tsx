"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { RecordForm } from "@/components/shared/record-form";
import { AmountField } from "@/components/ui/amount-field";
import { Card } from "@/components/ui/card";
import { TextAreaField } from "@/components/ui/text-area-field";
import { TextField } from "@/components/ui/text-field";
import { type MoneyAccount, useMoneyAccounts } from "@/features/money-accounts/api";
import { MoneyFields } from "@/features/money-accounts/money-fields";
import { useOpenItems } from "@/features/supplier-bills/api";
import { SupplierSelect, useSupplierOptions } from "@/features/suppliers/supplier-select";
import { today } from "@/lib/dates";
import { amountOf, optionalOf, textOf } from "@/lib/form";
import { moneyText, sum } from "@/lib/math";
import { useNewId } from "@/lib/new-id";
import { useFormatters } from "@/lib/use-formatters";
import {
  type PaymentInput,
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
            { onSuccess: () => router.replace(`/supplier-payments/${id}`) },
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
            onSave={(input) => update.mutate(input, { onSuccess: () => router.replace(href) })}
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
  const format = useFormatters();
  const params = useSearchParams();
  const [supplierId, setSupplierId] = useState(
    payment?.supplier.id ?? params.get("supplier") ?? "",
  );
  const { data: openItems } = useOpenItems(supplierId);
  // The supplier in the address is only chosen once the list is there.
  const { isLoading } = useSupplierOptions();

  function submit(form: FormData) {
    onSave({
      supplierId,
      date: textOf(form, "date"),
      amount: amountOf(form, "amount"),
      method: textOf(form, "method") as PaymentInput["method"],
      accountId: textOf(form, "accountId"),
      reference: optionalOf(form, "reference"),
      note: optionalOf(form, "note"),
    });
  }

  return (
    <RecordForm listHref={backHref} editable ready={!isLoading} save={save} onSave={submit}>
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
          <MoneyFields accounts={accounts} accountLabel={t("account")} saved={payment} />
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

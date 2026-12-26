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
import { useExecutives } from "@/features/dealers/api";
import { DealerSelect, useDealerOptions } from "@/features/dealers/dealer-select";
import { useReceivable } from "@/features/dues/api";
import { type MoneyAccount, useMoneyAccounts } from "@/features/money-accounts/api";
import { MoneyFields } from "@/features/money-accounts/money-fields";
import { today } from "@/lib/dates";
import { amountOf, optionalOf, textOf, trimAmount } from "@/lib/form";
import { useNewId } from "@/lib/new-id";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import { type PaymentDetail, type PaymentInput, paymentsApi } from "./api";

export function NewPaymentPage() {
  const t = useTranslations("Payments");
  const router = useRouter();
  const id = useNewId();
  const create = paymentsApi.useCreate();
  return (
    <>
      <PageHeader title={t("add")} />
      <PaymentForm
        backHref="/payments"
        save={create}
        onSave={(input) =>
          create.mutate({ ...input, id }, { onSuccess: () => router.replace(`/payments/${id}`) })
        }
      />
    </>
  );
}

export function EditPaymentPage({ id }: { id: string }) {
  const t = useTranslations("Documents");
  const router = useRouter();
  const payment = paymentsApi.useOne(id);
  const update = paymentsApi.useUpdate(id);
  const href = `/payments/${id}`;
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
  payment?: PaymentDetail;
  backHref: string;
  save: { isPending: boolean; error: Error | null };
  onSave: (input: PaymentInput) => void;
};

function PaymentForm(props: PaymentFormProps) {
  const accounts = useMoneyAccounts();
  return (
    <QueryState query={accounts}>{(data) => <Fields {...props} accounts={data} />}</QueryState>
  );
}

function Fields(props: PaymentFormProps & { accounts: MoneyAccount[] }) {
  const { payment, backHref, save, onSave, accounts } = props;
  const t = useTranslations("Payments");
  const documentT = useTranslations("Documents");
  const format = useFormatters();
  const params = useSearchParams();
  const { assignedOnly } = useSession();
  const { data: executives = [] } = useExecutives();
  const [dealerId, setDealerId] = useState(payment?.dealer.id ?? params.get("dealer") ?? "");
  const { data: account } = useReceivable(dealerId);
  // The dealer in the address is only chosen once the list is there.
  const { isLoading } = useDealerOptions();

  function submit(form: FormData) {
    onSave({
      dealerId,
      date: textOf(form, "date"),
      amount: amountOf(form, "amount"),
      method: textOf(form, "method") as PaymentInput["method"],
      accountId: textOf(form, "accountId"),
      reference: optionalOf(form, "reference"),
      chequeDate: optionalOf(form, "chequeDate"),
      bankName: optionalOf(form, "bankName"),
      collectorId: optionalOf(form, "collectorId"),
      note: optionalOf(form, "note"),
    });
  }

  return (
    <RecordForm listHref={backHref} editable ready={!isLoading} save={save} onSave={submit}>
      <Card title={documentT("details")}>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <DealerSelect
            current={payment?.dealer}
            value={dealerId}
            onChange={(event) => setDealerId(event.target.value)}
            hint={account && t("dueNow", { amount: format.money(account.due) })}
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
            defaultValue={trimAmount(payment?.amount ?? params.get("amount") ?? "")}
            required
          />
          <MoneyFields
            accounts={accounts}
            accountLabel={t("account")}
            saved={payment}
            chequeNeedsNumber
          >
            {(method) =>
              method === "CHEQUE" && (
                <>
                  <TextField
                    label={t("chequeDate")}
                    name="chequeDate"
                    type="date"
                    defaultValue={payment?.chequeDate ?? ""}
                  />
                  <TextField
                    label={t("bankName")}
                    name="bankName"
                    maxLength={100}
                    autoComplete="off"
                    defaultValue={payment?.bankName ?? ""}
                  />
                </>
              )
            }
          </MoneyFields>
          {!assignedOnly && (
            <SelectField
              label={t("collector")}
              name="collectorId"
              defaultValue={payment?.collector?.id ?? ""}
              options={[
                { value: "", label: "–" },
                ...executives.map(({ id, name }) => ({ value: id, label: name })),
              ]}
            />
          )}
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

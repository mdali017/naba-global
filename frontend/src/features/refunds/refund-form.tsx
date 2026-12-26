"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { RecordForm } from "@/components/shared/record-form";
import { AmountField } from "@/components/ui/amount-field";
import { Card } from "@/components/ui/card";
import { TextField } from "@/components/ui/text-field";
import { DealerSelect, useDealerOptions } from "@/features/dealers/dealer-select";
import { useReceivable } from "@/features/dues/api";
import { type MoneyAccount, useMoneyAccounts } from "@/features/money-accounts/api";
import { MoneyFields } from "@/features/money-accounts/money-fields";
import { today } from "@/lib/dates";
import { amountOf, optionalOf, textOf, trimAmount } from "@/lib/form";
import { useNewId } from "@/lib/new-id";
import { useFormatters } from "@/lib/use-formatters";
import { type Refund, type RefundInput, refundsApi } from "./api";

export function NewRefundPage() {
  const t = useTranslations("Refunds");
  const router = useRouter();
  const id = useNewId();
  const create = refundsApi.useCreate();
  return (
    <>
      <PageHeader title={t("add")} />
      <RefundForm
        backHref="/payments/refunds"
        save={create}
        onSave={(input) =>
          create.mutate(
            { ...input, id },
            { onSuccess: () => router.replace(`/payments/refunds/${id}`) },
          )
        }
      />
    </>
  );
}

export function EditRefundPage({ id }: { id: string }) {
  const t = useTranslations("Documents");
  const router = useRouter();
  const refund = refundsApi.useOne(id);
  const update = refundsApi.useUpdate(id);
  const href = `/payments/refunds/${id}`;
  return (
    <>
      <PageHeader title={t("editNumber", { number: refund.data?.number ?? "" })} />
      <QueryState query={refund}>
        {(data) => (
          <RefundForm
            refund={data}
            backHref={href}
            save={update}
            onSave={(input) => update.mutate(input, { onSuccess: () => router.replace(href) })}
          />
        )}
      </QueryState>
    </>
  );
}

type RefundFormProps = {
  refund?: Refund;
  backHref: string;
  save: { isPending: boolean; error: Error | null };
  onSave: (input: RefundInput) => void;
};

function RefundForm(props: RefundFormProps) {
  const accounts = useMoneyAccounts();
  return (
    <QueryState query={accounts}>{(data) => <Fields {...props} accounts={data} />}</QueryState>
  );
}

function Fields(props: RefundFormProps & { accounts: MoneyAccount[] }) {
  const { refund, backHref, save, onSave, accounts } = props;
  const t = useTranslations("Refunds");
  const paymentsT = useTranslations("Payments");
  const documentT = useTranslations("Documents");
  const suppliersT = useTranslations("SupplierPayments");
  const format = useFormatters();
  const params = useSearchParams();
  const [dealerId, setDealerId] = useState(refund?.dealer.id ?? params.get("dealer") ?? "");
  const { data: account } = useReceivable(dealerId);
  // The dealer in the address is only chosen once the list is there.
  const { isLoading } = useDealerOptions();

  function submit(form: FormData) {
    onSave({
      dealerId,
      date: textOf(form, "date"),
      amount: amountOf(form, "amount"),
      method: textOf(form, "method") as RefundInput["method"],
      accountId: textOf(form, "accountId"),
      reference: optionalOf(form, "reference"),
      reason: textOf(form, "reason"),
    });
  }

  return (
    <RecordForm listHref={backHref} editable ready={!isLoading} save={save} onSave={submit}>
      <Card title={documentT("details")}>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <DealerSelect
            current={refund?.dealer}
            value={dealerId}
            onChange={(event) => setDealerId(event.target.value)}
            hint={account && t("available", { amount: format.money(account.advance) })}
          />
          <TextField
            label={documentT("date")}
            name="date"
            type="date"
            max={today()}
            defaultValue={refund?.date ?? today()}
            required
          />
          <AmountField
            label={paymentsT("amount")}
            name="amount"
            defaultValue={trimAmount(refund?.amount ?? "")}
            required
          />
          <MoneyFields accounts={accounts} accountLabel={suppliersT("account")} saved={refund} />
          <TextField
            label={documentT("reason")}
            name="reason"
            minLength={3}
            maxLength={300}
            autoComplete="off"
            defaultValue={refund?.reason}
            required
          />
        </div>
      </Card>
    </RecordForm>
  );
}

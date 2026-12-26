"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { RecordForm } from "@/components/shared/record-form";
import { AmountField } from "@/components/ui/amount-field";
import { Card } from "@/components/ui/card";
import { TextField } from "@/components/ui/text-field";
import { useMoneyAccounts } from "@/features/money-accounts/api";
import { MoneyFields } from "@/features/money-accounts/money-fields";
import type { PaymentMethod } from "@/features/money-accounts/payment-methods";
import { today } from "@/lib/dates";
import { amountOf, optionalOf, textOf } from "@/lib/form";
import { useNewId } from "@/lib/new-id";
import { payoutsApi, usePeople } from "./api";
import { EmployeeSelect } from "./salary-form";

const listHref = "/salary-payments/payments";

/** Money before it is earned. A later salary takes it off. */
export function NewAdvancePage() {
  const t = useTranslations("Salaries");
  const documentT = useTranslations("Documents");
  const suppliersT = useTranslations("SupplierPayments");
  const router = useRouter();
  const id = useNewId();
  const create = payoutsApi.useCreate();
  const people = usePeople();
  const accounts = useMoneyAccounts();
  const [employeeId, setEmployeeId] = useState("");

  function submit(form: FormData) {
    const input = {
      id,
      employeeId,
      date: textOf(form, "date"),
      amount: amountOf(form, "amount"),
      method: textOf(form, "method") as PaymentMethod,
      accountId: textOf(form, "accountId"),
      reference: optionalOf(form, "reference"),
    };
    create.mutate(input, { onSuccess: () => router.replace(`${listHref}/${id}`) });
  }

  return (
    <>
      <PageHeader title={t("giveAdvance")} />
      <QueryState query={accounts}>
        {(data) => (
          <RecordForm
            listHref={listHref}
            editable
            ready={!people.isLoading}
            save={create}
            onSave={submit}
          >
            <Card title={documentT("details")}>
              <p className="mb-4 max-w-2xl text-sm text-muted">{t("advanceText")}</p>
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                <EmployeeSelect
                  people={people.data ?? []}
                  value={employeeId}
                  onChange={setEmployeeId}
                />
                <TextField
                  label={documentT("date")}
                  name="date"
                  type="date"
                  max={today()}
                  defaultValue={today()}
                  required
                />
                <AmountField label={t("amount")} name="amount" required />
                <MoneyFields accounts={data} accountLabel={suppliersT("account")} />
              </div>
            </Card>
          </RecordForm>
        )}
      </QueryState>
    </>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { RecordForm } from "@/components/shared/record-form";
import { Totals } from "@/components/shared/totals";
import { AmountField } from "@/components/ui/amount-field";
import { Card } from "@/components/ui/card";
import { SelectField } from "@/components/ui/select-field";
import { TextAreaField } from "@/components/ui/text-area-field";
import { today } from "@/lib/dates";
import { optionalOf, textOf, toAmount, trimAmount } from "@/lib/form";
import { decimalOf, moneyText } from "@/lib/math";
import { useNewId } from "@/lib/new-id";
import { useFormatters } from "@/lib/use-formatters";
import { type Person, salariesApi, type SalaryDetail, type SalaryInput, usePeople } from "./api";
import { useMonthOptions } from "./months";

export function NewSalaryPage() {
  const t = useTranslations("Salaries");
  const router = useRouter();
  const id = useNewId();
  const create = salariesApi.useCreate();
  return (
    <>
      <PageHeader title={t("add")} />
      <SalaryForm
        backHref="/salary-payments"
        save={create}
        onSave={(input) =>
          create.mutate(
            { ...input, id },
            { onSuccess: () => router.replace(`/salary-payments/${id}`) },
          )
        }
      />
    </>
  );
}

export function EditSalaryPage({ id }: { id: string }) {
  const t = useTranslations("Documents");
  const router = useRouter();
  const salary = salariesApi.useOne(id);
  const update = salariesApi.useUpdate(id);
  const href = `/salary-payments/${id}`;
  return (
    <>
      <PageHeader title={t("editNumber", { number: salary.data?.number ?? "" })} />
      <QueryState query={salary}>
        {(data) => (
          <SalaryForm
            salary={data}
            backHref={href}
            save={update}
            onSave={(input) => update.mutate(input, { onSuccess: () => router.replace(href) })}
          />
        )}
      </QueryState>
    </>
  );
}

type SalaryFormProps = {
  salary?: SalaryDetail;
  backHref: string;
  save: { isPending: boolean; error: Error | null };
  onSave: (input: SalaryInput) => void;
};

function SalaryForm(props: SalaryFormProps) {
  const people = usePeople();
  return <QueryState query={people}>{(data) => <Fields {...props} people={data} />}</QueryState>;
}

/** Zero is what an empty field means, so it is not shown. */
const amountText = (value = "") => trimAmount(value).replace(/^0$/, "");

function Fields(props: SalaryFormProps & { people: Person[] }) {
  const { salary, backHref, save, onSave, people } = props;
  const t = useTranslations("Salaries");
  const documentT = useTranslations("Documents");
  const format = useFormatters();
  const months = useMonthOptions(salary?.month);
  const [employeeId, setEmployeeId] = useState(salary?.employee.id ?? "");
  const [payable, setPayable] = useState(amountText(salary?.payable));
  const [deduction, setDeduction] = useState(amountText(salary?.deduction));
  const [advanceUsed, setAdvanceUsed] = useState(amountText(salary?.advanceUsed));
  const advance = people.find((person) => person.id === employeeId)?.advance ?? "0";
  const toPay = decimalOf(payable).minus(decimalOf(deduction)).minus(decimalOf(advanceUsed));

  function submit(form: FormData) {
    onSave({
      employeeId,
      month: textOf(form, "month"),
      payable: toAmount(payable),
      deduction: toAmount(deduction),
      advanceUsed: toAmount(advanceUsed),
      note: optionalOf(form, "note"),
    });
  }

  return (
    <RecordForm listHref={backHref} editable save={save} onSave={submit}>
      <Card title={documentT("details")}>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <EmployeeSelect people={people} value={employeeId} onChange={setEmployeeId} />
          <SelectField
            label={t("month")}
            name="month"
            defaultValue={salary?.month ?? today().slice(0, 7)}
            options={months}
          />
          <AmountField
            label={t("payable")}
            value={payable}
            onChange={(event) => setPayable(event.target.value)}
            required
          />
          <AmountField
            label={t("deduction")}
            hint={t("deductionHint")}
            value={deduction}
            onChange={(event) => setDeduction(event.target.value)}
          />
          <AmountField
            label={t("advanceUsed")}
            hint={t("advanceLeft", { amount: format.money(advance) })}
            value={advanceUsed}
            onChange={(event) => setAdvanceUsed(event.target.value)}
          />
          <TextAreaField
            label={documentT("note")}
            name="note"
            rows={2}
            maxLength={1000}
            defaultValue={salary?.note ?? ""}
          />
        </div>
        <div className="mt-4 ml-auto max-w-sm">
          <Totals rows={[]} total={[t("toPay"), format.money(moneyText(toPay))]} />
        </div>
      </Card>
    </RecordForm>
  );
}

type EmployeeSelectProps = { people: Person[]; value: string; onChange: (id: string) => void };

/** Everyone who works here, and someone who left but was chosen before. */
export function EmployeeSelect({ people, value, onChange }: EmployeeSelectProps) {
  const t = useTranslations("Salaries");
  const employeesT = useTranslations("Employees");
  const shown = people.filter((person) => person.isActive || person.id === value);
  return (
    <SelectField
      label={employeesT("employee")}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      options={[
        { value: "", label: t("chooseEmployee") },
        ...shown.map(({ id, name, code }) => ({ value: id, label: `${name} (${code})` })),
      ]}
      required
    />
  );
}

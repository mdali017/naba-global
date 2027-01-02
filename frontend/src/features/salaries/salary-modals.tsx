"use client";

import Decimal from "decimal.js";
import { Banknote } from "lucide-react";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { DataTable } from "@/components/shared/data-table";
import { Facts } from "@/components/shared/facts";
import { QueryState } from "@/components/shared/query-state";
import { Alert } from "@/components/ui/alert";
import { AmountField } from "@/components/ui/amount-field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FormActions, Modal } from "@/components/ui/modal";
import { SelectField } from "@/components/ui/select-field";
import { TextAreaField } from "@/components/ui/text-area-field";
import { TextField } from "@/components/ui/text-field";
import { useMoneyAccounts } from "@/features/money-accounts/api";
import {
  type PaymentMethod,
  paymentMethodNames,
  paymentMethods,
} from "@/features/money-accounts/payment-methods";
import { today } from "@/lib/dates";
import { toAmount, trimAmount } from "@/lib/form";
import { decimalOf, moneyText } from "@/lib/math";
import { useNewId } from "@/lib/new-id";
import { useSession } from "@/lib/session-context";
import { useApiErrorText } from "@/lib/use-api-error-text";
import { useFormatters } from "@/lib/use-formatters";
import {
  salariesApi,
  type Salary,
  useCreateDirectSalary,
  usePaySalary,
  usePeople,
} from "./api";
import { useMonthOptions } from "./months";

export function SalaryStatusBadge({ row }: { row: Pick<Salary, "status" | "paid" | "open"> }) {
  const t = useTranslations("Salaries.statuses");
  if (row.status === "POSTED") {
    const open = new Decimal(row.open);
    const paid = new Decimal(row.paid);
    if (open.lte(0)) return <Badge tone="success">{t("paid")}</Badge>;
    if (paid.gt(0)) return <Badge tone="warning">{t("partial")}</Badge>;
    return <Badge tone="danger">{t("due")}</Badge>;
  }
  if (row.status === "REVERSED") return <Badge tone="danger">{t("reversed")}</Badge>;
  if (row.status === "CANCELLED") return <Badge tone="neutral">{t("cancelled")}</Badge>;
  return <Badge tone="neutral">{t("draft")}</Badge>;
}

export function NewSalaryModal({ onClose }: { onClose: () => void }) {
  const t = useTranslations("Salaries");
  const employeesT = useTranslations("Employees");
  const documentT = useTranslations("Documents");
  const moneyT = useTranslations("Money");
  const paymentsT = useTranslations("Payments");
  const methodT = useTranslations("PaymentMethods");
  const commonT = useTranslations("Common");
  const format = useFormatters();
  const errorText = useApiErrorText();
  const { permissions } = useSession();
  const mayPost = permissions.includes("salaryPayments.post");
  const id = useNewId();
  const create = useCreateDirectSalary();
  const { data: people = [] } = usePeople();
  const { data: moneyAccounts = [] } = useMoneyAccounts(mayPost);
  const months = useMonthOptions();

  const [employeeId, setEmployeeId] = useState("");
  const [month, setMonth] = useState(today().slice(0, 7));
  const [payable, setPayable] = useState("");
  const [deduction, setDeduction] = useState("");
  const [advanceUsed, setAdvanceUsed] = useState("");
  const [note, setNote] = useState("");

  const [paidNow, setPaidNow] = useState("");
  const [payDate, setPayDate] = useState(today());
  const [method, setMethod] = useState<PaymentMethod>("CASH");
  const [accountId, setAccountId] = useState("");
  const [reference, setReference] = useState("");

  const activePeople = people.filter((person) => person.isActive);
  const advance = people.find((person) => person.id === employeeId)?.advance ?? "0";
  const toPay = Decimal.max(
    decimalOf(payable).minus(decimalOf(deduction)).minus(decimalOf(advanceUsed)),
    0,
  );
  const paidDecimal = decimalOf(paidNow);
  const remaining = Decimal.max(toPay.minus(paidDecimal), 0);

  const isCash = method === "CASH";
  const fittingAccounts = moneyAccounts.filter(
    (account) => account.kind === paymentMethods[method] && account.isActive,
  );
  const resolvedAccountId = fittingAccounts.some((account) => account.id === accountId)
    ? accountId
    : (fittingAccounts[0]?.id ?? "");

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const hasPayment = mayPost && paidDecimal.gt(0);
    create.mutate(
      {
        id,
        employeeId,
        month,
        payable: toAmount(payable),
        deduction: toAmount(deduction),
        advanceUsed: toAmount(advanceUsed),
        note: note.trim() || null,
        payment: hasPayment
          ? {
              date: payDate,
              amount: toAmount(paidNow),
              method,
              accountId: resolvedAccountId,
              reference: !isCash ? reference.trim() || null : null,
            }
          : undefined,
      },
      { onSuccess: onClose },
    );
  }

  return (
    <Modal size="xl" title={t("add")} onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        {create.error && <Alert>{errorText(create.error)}</Alert>}

        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            label={employeesT("employee")}
            value={employeeId}
            onChange={(event) => setEmployeeId(event.target.value)}
            options={[
              { value: "", label: t("chooseEmployee") },
              ...activePeople.map((person) => ({
                value: person.id,
                label: `${person.name} (${person.code})`,
              })),
            ]}
            required
          />
          <SelectField
            label={t("month")}
            value={month}
            onChange={(event) => setMonth(event.target.value)}
            options={months}
            required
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
            rows={2}
            maxLength={1000}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        </div>

        <div className="space-y-3 rounded-xl border border-border bg-surface-hover/40 p-4">
          <div className="flex justify-between gap-3 text-base font-semibold">
            <span>{t("toPay")}</span>
            <span className="numeric">{format.money(moneyText(toPay))}</span>
          </div>

          {mayPost && (
            <div className="space-y-3 border-t border-border pt-3">
              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <AmountField
                    label={t("paidNow")}
                    hint={t("paidNowHint")}
                    value={paidNow}
                    onChange={(event) => setPaidNow(event.target.value)}
                  />
                </div>
                {toPay.gt(0) && (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setPaidNow(toPay.toFixed(2))}
                    className="mb-5 shrink-0"
                  >
                    {t("fullPaid")}
                  </Button>
                )}
              </div>

              {paidDecimal.gt(0) && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <TextField
                    label={documentT("date")}
                    type="date"
                    max={today()}
                    value={payDate}
                    onChange={(event) => setPayDate(event.target.value)}
                    required
                  />
                  <SelectField
                    label={moneyT("method")}
                    value={method}
                    onChange={(event) => {
                      setMethod(event.target.value as PaymentMethod);
                      setAccountId("");
                    }}
                    options={paymentMethodNames.map((name) => ({
                      value: name,
                      label: methodT(name),
                    }))}
                    required
                  />
                  <SelectField
                    label={paymentsT("account")}
                    hint={fittingAccounts.length === 0 ? moneyT("noAccount") : undefined}
                    value={resolvedAccountId}
                    onChange={(event) => setAccountId(event.target.value)}
                    options={fittingAccounts.map((account) => ({
                      value: account.id,
                      label: account.name,
                    }))}
                    required
                  />
                  {!isCash && (
                    <TextField
                      label={moneyT("reference")}
                      value={reference}
                      maxLength={100}
                      onChange={(event) => setReference(event.target.value)}
                    />
                  )}
                </div>
              )}

              <div className="flex justify-between gap-3 text-sm font-semibold">
                <span>{t("open")}</span>
                <span className={remaining.gt(0) ? "numeric text-danger" : "numeric text-success"}>
                  {format.money(moneyText(remaining))}
                </span>
              </div>
            </div>
          )}
        </div>

        <FormActions>
          <Button type="button" variant="secondary" onClick={onClose}>
            {commonT("cancel")}
          </Button>
          <Button
            type="submit"
            disabled={
              create.isPending ||
              !employeeId ||
              !decimalOf(payable).gt(0) ||
              (paidDecimal.gt(0) && !resolvedAccountId)
            }
          >
            {create.isPending ? t("saving") : t("saveSalary")}
          </Button>
        </FormActions>
      </form>
    </Modal>
  );
}

export function PaySalaryModal({ salary, onClose }: { salary: Salary; onClose: () => void }) {
  const t = useTranslations("Salaries");
  const employeesT = useTranslations("Employees");
  const documentT = useTranslations("Documents");
  const moneyT = useTranslations("Money");
  const paymentsT = useTranslations("Payments");
  const methodT = useTranslations("PaymentMethods");
  const commonT = useTranslations("Common");
  const format = useFormatters();
  const errorText = useApiErrorText();
  const payId = useNewId();
  const pay = usePaySalary();
  const { data: moneyAccounts = [] } = useMoneyAccounts(true);

  const [amount, setAmount] = useState(trimAmount(salary.open));
  const [date, setDate] = useState(today());
  const [method, setMethod] = useState<PaymentMethod>("CASH");
  const [accountId, setAccountId] = useState("");
  const [reference, setReference] = useState("");

  const isCash = method === "CASH";
  const fittingAccounts = moneyAccounts.filter(
    (account) => account.kind === paymentMethods[method] && account.isActive,
  );
  const resolvedAccountId = fittingAccounts.some((account) => account.id === accountId)
    ? accountId
    : (fittingAccounts[0]?.id ?? "");

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    pay.mutate(
      {
        salaryId: salary.id,
        id: payId,
        date,
        amount: toAmount(amount),
        method,
        accountId: resolvedAccountId,
        reference: !isCash ? reference.trim() || null : null,
      },
      { onSuccess: onClose },
    );
  }

  return (
    <Modal title={`${t("pay")} — ${salary.number}`} onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        {pay.error && <Alert>{errorText(pay.error)}</Alert>}

        <div className="space-y-1 rounded-xl border border-border bg-surface-hover/40 p-3.5 text-sm">
          <div className="flex justify-between gap-3">
            <span className="text-muted">{employeesT("employee")}</span>
            <span className="font-medium">{salary.employee.name}</span>
          </div>
          <div className="flex justify-between gap-3">
            <span className="text-muted">{t("month")}</span>
            <span>{format.monthYear(salary.month)}</span>
          </div>
          <div className="flex justify-between gap-3">
            <span className="text-muted">{t("paid")}</span>
            <span className="numeric text-success">{format.money(salary.paid)}</span>
          </div>
          <div className="flex justify-between gap-3 border-t border-border pt-1.5 font-semibold">
            <span>{t("open")}</span>
            <span className="numeric text-danger">{format.money(salary.open)}</span>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <AmountField
            label={t("amount")}
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            required
          />
          <TextField
            label={documentT("date")}
            type="date"
            max={today()}
            value={date}
            onChange={(event) => setDate(event.target.value)}
            required
          />
          <SelectField
            label={moneyT("method")}
            value={method}
            onChange={(event) => {
              setMethod(event.target.value as PaymentMethod);
              setAccountId("");
            }}
            options={paymentMethodNames.map((name) => ({
              value: name,
              label: methodT(name),
            }))}
            required
          />
          <SelectField
            label={paymentsT("account")}
            hint={fittingAccounts.length === 0 ? moneyT("noAccount") : undefined}
            value={resolvedAccountId}
            onChange={(event) => setAccountId(event.target.value)}
            options={fittingAccounts.map((account) => ({
              value: account.id,
              label: account.name,
            }))}
            required
          />
          {!isCash && (
            <TextField
              label={moneyT("reference")}
              value={reference}
              maxLength={100}
              onChange={(event) => setReference(event.target.value)}
              className="sm:col-span-2"
            />
          )}
        </div>

        <FormActions>
          <Button type="button" variant="secondary" onClick={onClose}>
            {commonT("cancel")}
          </Button>
          <Button
            type="submit"
            disabled={pay.isPending || !resolvedAccountId || !decimalOf(amount).gt(0)}
          >
            {pay.isPending ? t("saving") : t("pay")}
          </Button>
        </FormActions>
      </form>
    </Modal>
  );
}

export function ViewSalaryModal({
  id,
  onPay,
  onClose,
}: {
  id: string;
  onPay?: (salary: Salary) => void;
  onClose: () => void;
}) {
  const t = useTranslations("Salaries");
  const employeesT = useTranslations("Employees");
  const documentT = useTranslations("Documents");
  const methodT = useTranslations("PaymentMethods");
  const commonT = useTranslations("Common");
  const format = useFormatters();
  const query = salariesApi.useOne(id);

  return (
    <Modal size="xl" title={query.data?.number ?? t("salary")} onClose={onClose}>
      <QueryState query={query}>
        {(data) => {
          const canPay =
            onPay && data.status === "POSTED" && new Decimal(data.open).gt(0);
          return (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <SalaryStatusBadge row={data} />
                {canPay && (
                  <Button onClick={() => onPay(data)} className="min-h-9 px-3 text-xs">
                    <Banknote aria-hidden className="size-3.5" />
                    {t("pay")}
                  </Button>
                )}
              </div>

              <div className="rounded-xl border border-border bg-surface p-4">
                <Facts
                  items={[
                    [employeesT("employee"), `${data.employee.name} (${data.employee.code})`],
                    [t("month"), format.monthYear(data.month)],
                    [t("payable"), format.money(data.payable)],
                    [t("deduction"), format.money(data.deduction)],
                    [t("advanceUsed"), format.money(data.advanceUsed)],
                    [t("toPay"), format.money(data.toPay)],
                    [t("paid"), data.status === "POSTED" ? format.money(data.paid) : "–"],
                    [t("open"), data.status === "POSTED" ? format.money(data.open) : "–"],
                    [documentT("note"), data.note],
                  ]}
                />
              </div>

              <div className="rounded-xl border border-border bg-surface p-4">
                <h3 className="mb-3 text-sm font-semibold">{t("payments")}</h3>
                {data.payments.length === 0 ? (
                  <p className="text-sm text-muted">{t("noPayments")}</p>
                ) : (
                  <DataTable
                    caption={t("payments")}
                    columns={[
                      { key: "number", header: documentT("number"), cell: (row) => row.number },
                      { key: "date", header: documentT("date"), cell: (row) => format.date(row.date) },
                      { key: "method", header: t("kind"), cell: (row) => methodT(row.method) },
                      {
                        key: "amount",
                        header: t("amount"),
                        align: "end",
                        cell: (row) => format.money(row.amount),
                      },
                    ]}
                    rows={data.payments}
                    rowKey={(row) => row.id}
                  />
                )}
              </div>

              <FormActions>
                <Button variant="secondary" onClick={onClose}>
                  {commonT("close")}
                </Button>
              </FormActions>
            </div>
          );
        }}
      </QueryState>
    </Modal>
  );
}

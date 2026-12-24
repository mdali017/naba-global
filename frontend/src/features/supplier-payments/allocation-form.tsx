"use client";

import { useTranslations } from "next-intl";
import { type SubmitEvent, useState } from "react";
import { QueryState } from "@/components/shared/query-state";
import { Totals } from "@/features/purchase-orders/order-form";
import { Alert } from "@/components/ui/alert";
import { AmountField } from "@/components/ui/amount-field";
import { Button } from "@/components/ui/button";
import { SelectField } from "@/components/ui/select-field";
import { type OpenItem, useOpenItems } from "@/features/supplier-bills/api";
import { toAmount } from "@/lib/form";
import { Decimal, decimalOf, moneyText, sum } from "@/lib/math";
import { useApiErrorText } from "@/lib/use-api-error-text";
import { useFormatters } from "@/lib/use-formatters";
import { supplierPaymentsApi } from "./api";
import { shareOut } from "./share-out";

type AllocationFormProps = {
  paymentId: string;
  supplierId: string;
  /** What there is to share out. */
  available: string;
  /** Address of the action, and the text on its button. */
  path: "post" | "use-advance";
  label: string;
};

const keyOf = (item: OpenItem) => item.billId ?? "opening";

/** Shows which bills an amount will pay, the oldest first, or lets someone share it out. */
export function AllocationForm(props: AllocationFormProps) {
  const openItems = useOpenItems(props.supplierId);
  return (
    <QueryState query={openItems}>{(items) => <Form {...props} items={items} />}</QueryState>
  );
}

function Form(props: AllocationFormProps & { items: OpenItem[] }) {
  const { paymentId, available, path, label, items } = props;
  const t = useTranslations("SupplierPayments");
  const billsT = useTranslations("SupplierBills");
  const openingT = useTranslations("Opening");
  const errorText = useApiErrorText();
  const format = useFormatters();
  const act = supplierPaymentsApi.useAct(paymentId);
  const [byHand, setByHand] = useState(false);
  const [typed, setTyped] = useState<Record<string, string>>({});

  const shares = shareOut(
    available,
    items.map((item) => item.open),
  );
  const oldestFirst = Object.fromEntries(items.map((item, index) => [keyOf(item), shares[index]!]));
  const amountFor = (item: OpenItem) =>
    byHand ? (typed[keyOf(item)] ?? "") : oldestFirst[keyOf(item)]!;
  const used = sum(items.map((item) => decimalOf(amountFor(item))));
  const rest = new Decimal(available).minus(used);

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const allocations = items
      .map((item) => ({ billId: item.billId, amount: toAmount(amountFor(item)) }))
      .filter((row) => Number(row.amount) > 0);
    act.mutate({ path, body: byHand ? { allocations } : {} });
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {items.length === 0 ? (
        <p className="text-sm">{t("nothingOpen")}</p>
      ) : (
        <>
          <SelectField
            label={t("share")}
            value={byHand ? "hand" : "oldest"}
            onChange={(event) => {
              setByHand(event.target.value === "hand");
              setTyped(oldestFirst);
              act.reset();
            }}
            options={[
              { value: "oldest", label: t("oldestFirst") },
              { value: "hand", label: t("byHand") },
            ]}
            className="max-w-md"
          />
          <ul className="divide-y divide-border">
            {items.map((item) => (
              <li
                key={keyOf(item)}
                className="grid gap-x-4 gap-y-2 py-3 text-sm sm:grid-cols-[1fr_12rem] sm:items-center"
              >
                <div>
                  <p className="font-medium">
                    {item.number ? `${item.number} (${item.invoiceNumber})` : openingT("title")}
                  </p>
                  <p className="text-muted">
                    {item.dueDate && `${billsT("dueDate")}: ${format.date(item.dueDate)}, `}
                    {billsT("open")}: {format.money(item.open)}
                  </p>
                </div>
                {byHand ? (
                  <AmountField
                    label={t("payNow")}
                    value={amountFor(item)}
                    onChange={(event) => setTyped({ ...typed, [keyOf(item)]: event.target.value })}
                  />
                ) : (
                  <p className="numeric font-medium sm:text-right">
                    {format.money(moneyText(decimalOf(amountFor(item))))}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="ml-auto max-w-sm">
        <Totals
          rows={[[t("forBills"), format.money(moneyText(used))]]}
          total={[t("advance"), format.money(moneyText(rest))]}
        />
      </div>
      {rest.isNegative() && <Alert>{t("tooMuch")}</Alert>}
      {act.isError && <Alert>{errorText(act.error)}</Alert>}
      <div className="flex flex-col sm:flex-row sm:justify-end">
        <Button
          type="submit"
          disabled={act.isPending || rest.isNegative() || (path === "use-advance" && used.isZero())}
        >
          {label}
        </Button>
      </div>
    </form>
  );
}

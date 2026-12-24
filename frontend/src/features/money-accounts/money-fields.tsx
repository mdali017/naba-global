"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";
import { SelectField } from "@/components/ui/select-field";
import { TextField } from "@/components/ui/text-field";
import type { MoneyAccount } from "./api";
import { type PaymentMethod, paymentMethodNames, paymentMethods } from "./payment-methods";

type MoneyFieldsProps = {
  /** Loaded before the form is shown, because the first fitting one is chosen for you. */
  accounts: MoneyAccount[];
  /** Such as "Paid from". */
  accountLabel: string;
  saved?: { method: PaymentMethod; account: { id: string }; reference?: string | null };
  /** Whether the number of a cheque has to be there. */
  chequeNeedsNumber?: boolean;
  /** More fields for this method, such as the bank of a cheque. */
  children?: (method: PaymentMethod) => ReactNode;
};

/** How something is paid, the account that fits, and its reference. Read as form fields. */
export function MoneyFields(props: MoneyFieldsProps) {
  const { accounts, accountLabel, saved, chequeNeedsNumber = false, children } = props;
  const t = useTranslations("Money");
  const methodT = useTranslations("PaymentMethods");
  const [method, setMethod] = useState<PaymentMethod>(saved?.method ?? "CASH");
  const fitting = accounts.filter(
    (account) =>
      account.kind === paymentMethods[method] &&
      (account.isActive || account.id === saved?.account.id),
  );
  const isCheque = method === "CHEQUE";

  return (
    <>
      <SelectField
        label={t("method")}
        name="method"
        value={method}
        onChange={(event) => setMethod(event.target.value as PaymentMethod)}
        options={paymentMethodNames.map((name) => ({ value: name, label: methodT(name) }))}
      />
      <SelectField
        // Another method has other accounts, so the choice starts again.
        key={paymentMethods[method]}
        label={accountLabel}
        hint={fitting.length === 0 ? t("noAccount") : undefined}
        name="accountId"
        defaultValue={
          fitting.some((account) => account.id === saved?.account.id)
            ? saved?.account.id
            : fitting[0]?.id
        }
        options={fitting.map(({ id, name }) => ({ value: id, label: name }))}
        required
      />
      <TextField
        label={t(isCheque ? "chequeNumber" : "reference")}
        name="reference"
        maxLength={100}
        autoComplete="off"
        defaultValue={saved?.reference ?? ""}
        required={isCheque && chequeNeedsNumber}
      />
      {children?.(method)}
    </>
  );
}

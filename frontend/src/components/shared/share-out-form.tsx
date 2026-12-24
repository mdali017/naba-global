"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, type SubmitEvent, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { AmountField } from "@/components/ui/amount-field";
import { Button } from "@/components/ui/button";
import { SelectField } from "@/components/ui/select-field";
import { toAmount } from "@/lib/form";
import type { AmountText } from "@/lib/formatters";
import { Decimal, decimalOf, moneyText, sum } from "@/lib/math";
import { shareOut } from "@/lib/share-out";
import { useApiErrorText } from "@/lib/use-api-error-text";
import { useFormatters } from "@/lib/use-formatters";
import { Totals } from "./totals";

export type ShareItem = {
  key: string;
  title: string;
  note: ReactNode;
  open: AmountText;
  /** What the API needs to find it again. */
  target: object;
};

type ShareOutFormProps = {
  items: ShareItem[];
  /** What there is to share out. */
  available: string;
  /** Such as "For bills". */
  usedLabel: string;
  label: string;
  /** Whether using nothing makes sense, because the whole amount can become an advance. */
  mayBeNothing: boolean;
  action: { isPending: boolean; error: Error | null; reset: () => void };
  /** Fields above the list. */
  children?: ReactNode;
  /** Without allocations the API shares it out itself, the oldest first. */
  onSubmit: (allocations: object[] | undefined, form: FormData) => void;
};

/** Shows what an amount will settle, the oldest first, or lets someone share it out. */
export function ShareOutForm(props: ShareOutFormProps) {
  const { items, available, usedLabel, label, mayBeNothing, action, children, onSubmit } = props;
  const t = useTranslations("ShareOut");
  const errorText = useApiErrorText();
  const format = useFormatters();
  const [byHand, setByHand] = useState(false);
  const [typed, setTyped] = useState<Record<string, string>>({});

  const shares = shareOut(
    available,
    items.map((item) => item.open),
  );
  const oldestFirst = Object.fromEntries(items.map(({ key }, index) => [key, shares[index]!]));
  const amountFor = ({ key }: ShareItem) => (byHand ? (typed[key] ?? "") : oldestFirst[key]!);
  const used = sum(items.map((item) => decimalOf(amountFor(item))));
  const rest = new Decimal(available).minus(used);

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const allocations = items
      .map((item) => ({ ...item.target, amount: toAmount(amountFor(item)) }))
      .filter((row) => Number(row.amount) > 0);
    onSubmit(byHand ? allocations : undefined, new FormData(event.currentTarget));
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {children}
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
              action.reset();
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
                key={item.key}
                className="grid gap-x-4 gap-y-2 py-3 text-sm sm:grid-cols-[1fr_12rem] sm:items-center"
              >
                <div>
                  <p className="font-medium">{item.title}</p>
                  <p className="text-muted">{item.note}</p>
                </div>
                {byHand ? (
                  <AmountField
                    label={t("payNow")}
                    value={amountFor(item)}
                    onChange={(event) => setTyped({ ...typed, [item.key]: event.target.value })}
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
          rows={[[usedLabel, format.money(moneyText(used))]]}
          total={[t("advance"), format.money(moneyText(rest))]}
        />
      </div>
      {rest.isNegative() && <Alert>{t("tooMuch")}</Alert>}
      {action.error && <Alert>{errorText(action.error)}</Alert>}
      <div className="flex flex-col sm:flex-row sm:justify-end">
        <Button
          type="submit"
          disabled={action.isPending || rest.isNegative() || (!mayBeNothing && used.isZero())}
        >
          {label}
        </Button>
      </div>
    </form>
  );
}

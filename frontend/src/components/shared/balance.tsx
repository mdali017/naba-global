import { useTranslations } from "next-intl";
import type { AmountText } from "@/lib/formatters";
import { useFormatters } from "@/lib/use-formatters";
import type { Party } from "./opening-balance";

/** Says in words whether an amount is owed or was paid in advance, never by a minus sign alone. */
export function useBalanceText(party: Party) {
  const t = useTranslations("Opening");
  const format = useFormatters();
  return (balance: AmountText) => {
    const isAdvance = balance.startsWith("-");
    const amount = format.money(balance.replace("-", "") as AmountText);
    const label = Number(balance) === 0 ? t("settled") : t(`${party}.${isAdvance ? "advance" : "due"}`);
    return { label, amount };
  };
}

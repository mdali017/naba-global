import DecimalJs from "decimal.js";
import type { AmountText } from "./formatters";
import { toAmount } from "./form";

/** The same precision and rounding as the API, so a preview shows what will be saved. */
export const Decimal = DecimalJs.clone({ precision: 40, rounding: DecimalJs.ROUND_HALF_UP });
export type Decimal = DecimalJs;

/** What someone is typing. Anything that is not a number yet counts as zero. */
export function decimalOf(text: string) {
  const amount = toAmount(text);
  return new Decimal(/^\d+(\.\d+)?$/.test(amount) ? amount : 0);
}

export const sum = (values: DecimalJs.Value[]) =>
  values.reduce<Decimal>((total, value) => total.plus(value), new Decimal(0));

export const moneyText = (value: Decimal) => value.toFixed(2) as AmountText;

/** A line of a purchase order before tax: quantity times price, less the discount. */
export const netOf = (line: { quantity: string; unitCost: string; discount: string }) =>
  decimalOf(line.quantity)
    .times(decimalOf(line.unitCost))
    .toDecimalPlaces(2)
    .minus(decimalOf(line.discount));

export const percentOf = (amount: Decimal, rate: string) =>
  amount.times(decimalOf(rate)).dividedBy(100).toDecimalPlaces(2);

import { z } from "zod";
import { Prisma } from "../generated/prisma/client.js";

/** decimal.js, as bundled with Prisma. Precise enough for a quantity times a unit cost. */
export const Decimal = Prisma.Decimal.clone({
  precision: 40,
  rounding: Prisma.Decimal.ROUND_HALF_UP,
});
export type Decimal = InstanceType<typeof Decimal>;
export type DecimalValue = ConstructorParameters<typeof Prisma.Decimal>[0];

export const sum = (values: DecimalValue[]) =>
  values.reduce<Decimal>((total, value) => total.plus(value), new Decimal(0));

/**
 * The part of an amount that belongs to a part of a quantity. `before` was already taken, so all
 * parts together give exactly the whole amount, however they are rounded.
 */
export function shareOf(
  amount: DecimalValue,
  whole: DecimalValue,
  part: DecimalValue,
  before: DecimalValue = 0,
) {
  const upTo = (quantity: Decimal) =>
    roundMoney(new Decimal(amount).times(quantity).dividedBy(whole));
  const start = new Decimal(before);
  return upTo(start.plus(part)).minus(upTo(start));
}

export const roundMoney = (value: DecimalValue) => new Decimal(value).toDecimalPlaces(2);

/** Text for the database and the API: money has 2 decimals, quantity 4, unit cost 6. */
export const moneyText = (value: DecimalValue) => new Decimal(value).toFixed(2);
export const quantityText = (value: DecimalValue) => new Decimal(value).toFixed(4);
export const costText = (value: DecimalValue) => new Decimal(value).toFixed(6);

const decimalText = (scale: number, sign = "") =>
  z
    .string()
    .trim()
    .regex(new RegExp(`^${sign}\\d{1,12}(\\.\\d{1,${scale}})?$`));

/** Amounts arrive as text, never as JSON numbers, so nothing is lost on the way. */
export const moneySchema = decimalText(2);
export const signedMoneySchema = decimalText(2, "-?");
export const quantitySchema = decimalText(4);
export const costSchema = decimalText(6);
export const positiveMoneySchema = moneySchema.refine((value) => Number(value) > 0);
export const positiveQuantitySchema = quantitySchema.refine((value) => Number(value) > 0);
/** More than zero. */
export const factorSchema = costSchema.refine((value) => Number(value) > 0);

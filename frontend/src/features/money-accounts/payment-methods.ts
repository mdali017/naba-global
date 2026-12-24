import type { MoneyKind } from "./api";

/** The kind of account that goes with each way to pay. */
export const paymentMethods = {
  CASH: "CASH",
  BANK: "BANK",
  CHEQUE: "BANK",
  MOBILE: "MOBILE",
} as const satisfies Record<string, MoneyKind>;
export type PaymentMethod = keyof typeof paymentMethods;
export const paymentMethodNames = Object.keys(paymentMethods) as PaymentMethod[];

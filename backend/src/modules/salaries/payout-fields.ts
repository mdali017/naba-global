import type { Prisma } from "../../generated/prisma/client.js";
import { fromDate } from "../../lib/dates.js";
import { moneyText } from "../../lib/money.js";

export const payoutFields = {
  id: true,
  number: true,
  date: true,
  amount: true,
  method: true,
  reference: true,
  status: true,
  account: { select: { id: true, name: true } },
  employee: { select: { id: true, code: true, name: true } },
  /** Empty for an advance. */
  salary: { select: { id: true, number: true, month: true } },
} satisfies Prisma.SalaryPaymentSelect;

type Row = Prisma.SalaryPaymentGetPayload<{ select: typeof payoutFields }>;

export const presentPayout = ({ salary, ...row }: Row) => ({
  ...row,
  date: fromDate(row.date),
  amount: moneyText(row.amount),
  salary: salary && { ...salary, month: fromDate(salary.month).slice(0, 7) },
});

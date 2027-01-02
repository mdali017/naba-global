import { z } from "zod";
import { DocumentStatus, PaymentMethod } from "../../generated/prisma/enums.js";
import { today } from "../../lib/dates.js";
import { moneySchema, positiveMoneySchema } from "../../lib/money.js";
import { pageQuery } from "../../lib/pagination.js";
import { daySchema, newId, optionalText, pastDaySchema } from "../../lib/schemas.js";

/** Such as 2026-12. */
const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);

export const salarySchema = z.object({
  employeeId: z.uuid(),
  month: monthSchema.refine((month) => month <= today().slice(0, 7), "Not in the future"),
  payable: positiveMoneySchema,
  /** Not paid at all, such as for days not worked. */
  deduction: moneySchema.default("0"),
  /** Already paid as an advance. */
  advanceUsed: moneySchema.default("0"),
  note: optionalText(1000),
});
export const newSalarySchema = salarySchema.extend({ id: newId });

export const directSalaryPaymentSchema = z.object({
  date: pastDaySchema.optional(),
  amount: positiveMoneySchema,
  method: z.enum(PaymentMethod),
  accountId: z.uuid(),
  reference: optionalText(100),
});

export const newDirectSalarySchema = newSalarySchema.extend({
  payment: directSalaryPaymentSchema.optional(),
});

const order = z.enum(["asc", "desc"]).default("desc");

export const listSalariesSchema = z.object({
  ...pageQuery,
  search: z.string().trim().max(100).optional(),
  status: z.enum(DocumentStatus).optional(),
  employeeId: z.uuid().optional(),
  month: monthSchema.optional(),
  sort: z.enum(["month", "number"]).default("month"),
  order,
});

/** Money for one salary, all of it or a part. */
export const payoutSchema = z.object({
  id: newId,
  date: pastDaySchema,
  amount: positiveMoneySchema,
  method: z.enum(PaymentMethod),
  accountId: z.uuid(),
  reference: optionalText(100),
});
export const advanceSchema = payoutSchema.extend({ employeeId: z.uuid() });

export const listPayoutsSchema = z.object({
  ...pageQuery,
  search: z.string().trim().max(100).optional(),
  status: z.enum(DocumentStatus).optional(),
  employeeId: z.uuid().optional(),
  kind: z.enum(["salary", "advance"]).optional(),
  from: daySchema.optional(),
  to: daySchema.optional(),
  sort: z.enum(["date", "number"]).default("date"),
  order,
});

export type SalaryInput = z.infer<typeof salarySchema>;
export type NewSalaryInput = z.infer<typeof newSalarySchema>;
export type NewDirectSalaryInput = z.infer<typeof newDirectSalarySchema>;
export type ListSalariesQuery = z.infer<typeof listSalariesSchema>;
export type PayoutInput = z.infer<typeof payoutSchema>;
export type AdvanceInput = z.infer<typeof advanceSchema>;
export type ListPayoutsQuery = z.infer<typeof listPayoutsSchema>;

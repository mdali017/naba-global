import { z } from "zod";
import { DocumentStatus } from "../../generated/prisma/enums.js";
import { moneySchema } from "../../lib/money.js";
import { pageQuery } from "../../lib/pagination.js";
import { daySchema, newId, optionalText, pastDaySchema } from "../../lib/schemas.js";

const billFields = z.object({
  supplierId: z.uuid(),
  /** Posted receipts of this supplier. Each can be on one bill only. */
  receiptIds: z
    .array(z.uuid())
    .min(1)
    .max(50)
    .transform((ids) => [...new Set(ids)]),
  /** Number on the supplier's invoice. */
  invoiceNumber: z.string().trim().min(1).max(60),
  date: pastDaySchema,
  dueDate: daySchema,
  netAmount: moneySchema,
  taxAmount: moneySchema.default("0"),
  note: optionalText(1000),
});

const dueRule = {
  check: ({ date, dueDate }: { date: string; dueDate: string }) => dueDate >= date,
  error: { path: ["dueDate"], message: "Before the date of the bill" },
};

export const billSchema = billFields.refine(dueRule.check, dueRule.error);
export const newBillSchema = billFields.extend({ id: newId }).refine(dueRule.check, dueRule.error);

export const listBillsSchema = z.object({
  ...pageQuery,
  search: z.string().trim().max(100).optional(),
  status: z.enum(DocumentStatus).optional(),
  supplierId: z.uuid().optional(),
  /** Posted bills whose due date has passed. */
  overdue: z.enum(["true"]).optional(),
  from: daySchema.optional(),
  to: daySchema.optional(),
  sort: z.enum(["date", "dueDate", "number"]).default("date"),
  order: z.enum(["asc", "desc"]).default("desc"),
});

export type BillInput = z.infer<typeof billSchema>;
export type NewBillInput = z.infer<typeof newBillSchema>;
export type ListBillsQuery = z.infer<typeof listBillsSchema>;

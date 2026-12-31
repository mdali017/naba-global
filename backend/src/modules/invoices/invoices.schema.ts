import { z } from "zod";
import { pageQuery } from "../../lib/pagination.js";
import { daySchema } from "../../lib/schemas.js";

export const listInvoicesSchema = z.object({
  ...pageQuery,
  search: z.string().trim().max(100).optional(),
  /** "open" is anything not fully paid, "overdue" what is past its due date. */
  state: z.enum(["open", "overdue", "paid"]).optional(),
  dealerId: z.uuid().optional(),
  from: daySchema.optional(),
  to: daySchema.optional(),
  sort: z.enum(["date", "number", "dueDate", "total"]).default("date"),
  order: z.enum(["asc", "desc"]).default("desc"),
  language: z.enum(["en", "bn"]).default("en"),
});

export const invoiceKinds = ["TAX", "ORDER", "PAYMENT"] as const;
export type InvoiceKind = (typeof invoiceKinds)[number];

export const listAllInvoicesSchema = z.object({
  ...pageQuery,
  search: z.string().trim().max(100).optional(),
  kind: z.enum(invoiceKinds).optional(),
  dealerId: z.uuid().optional(),
  from: daySchema.optional(),
  to: daySchema.optional(),
  sort: z.enum(["date", "total"]).default("date"),
  order: z.enum(["asc", "desc"]).default("desc"),
});

export type ListInvoicesQuery = z.infer<typeof listInvoicesSchema>;
export type ListAllInvoicesQuery = z.infer<typeof listAllInvoicesSchema>;

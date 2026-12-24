import { z } from "zod";
import { pageQuery } from "../../lib/pagination.js";
import { daySchema, optionalDay, optionalId } from "../../lib/schemas.js";

export const listReceivablesSchema = z.object({
  ...pageQuery,
  search: z.string().trim().max(100).optional(),
  state: z.enum(["due", "overdue", "advance", "followUp"]).optional(),
  salesExecutiveId: z.uuid().optional(),
  sort: z.enum(["name", "due", "overdue"]).default("overdue"),
  order: z.enum(["asc", "desc"]).default("desc"),
  language: z.enum(["en", "bn"]).default("en"),
});

const languageField = { language: z.enum(["en", "bn"]).default("en") };

export const statementSchema = z
  .object({ from: daySchema, to: daySchema, ...languageField })
  .refine((query) => query.from <= query.to, { path: ["to"] });

export const languageSchema = z.object(languageField);

export const followUpSchema = z.object({
  note: z.string().trim().min(3).max(500),
  nextDate: optionalDay,
  assignedTo: optionalId,
});

export type ListReceivablesQuery = z.infer<typeof listReceivablesSchema>;
export type StatementQuery = z.infer<typeof statementSchema>;
export type FollowUpInput = z.infer<typeof followUpSchema>;

import { z } from "zod";
import { today } from "../../lib/dates.js";
import { pageQuery } from "../../lib/pagination.js";
import { daySchema } from "../../lib/schemas.js";

export const languageSchema = z.object({ language: z.enum(["en", "bn"]).default("en") });

const word = z.string().regex(/^\w+$/).max(40);

/** What every report can be asked for. Filters that a report does not have are left alone. */
export const reportSchema = z
  .object({
    ...pageQuery,
    ...languageSchema.shape,
    from: daySchema.optional(),
    to: daySchema.optional(),
    /** How the rows are put together, such as "dealer" or "month". */
    by: word.optional(),
    search: z.string().trim().max(100).optional(),
    sort: word.optional(),
    order: z.enum(["asc", "desc"]).optional(),
    dealerId: z.uuid().optional(),
    salesExecutiveId: z.uuid().optional(),
    territoryId: z.uuid().optional(),
    itemId: z.uuid().optional(),
    supplierId: z.uuid().optional(),
    accountId: z.uuid().optional(),
    employeeId: z.uuid().optional(),
    actorId: z.uuid().optional(),
    itemType: word.optional(),
    method: word.optional(),
    due: word.optional(),
    orderStatus: z.enum(["PROCESSING", "COMPLETE", "CANCELLED"]).optional(),
    activity: word.optional(),
  })
  // Without dates: this month until today.
  .transform(({ from, to = today(), ...query }) => ({
    ...query,
    to,
    from: from ?? `${to.slice(0, 7)}-01`,
  }))
  .refine(({ from, to }) => from <= to, "The first day is after the last");

export type ReportQuery = z.infer<typeof reportSchema>;

export const filterNames = [
  "dealerId",
  "salesExecutiveId",
  "territoryId",
  "itemId",
  "supplierId",
  "accountId",
  "employeeId",
  "actorId",
  "itemType",
  "method",
  "due",
  "orderStatus",
  "activity",
] as const satisfies (keyof ReportQuery)[];
export type FilterName = (typeof filterNames)[number];

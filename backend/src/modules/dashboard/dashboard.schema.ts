import { z } from "zod";
import { daySchema } from "../../lib/schemas.js";

export const dashboardSchema = z
  .object({
    period: z.enum(["today", "month", "lastMonth", "year"]).default("month"),
    /** Days of one's own. They win over the period. */
    from: daySchema.optional(),
    to: daySchema.optional(),
  })
  .refine(({ from, to }) => !from || !to || from <= to, "The first day is after the last");

export type DashboardQuery = z.infer<typeof dashboardSchema>;

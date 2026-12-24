import { z } from "zod";
import { pageQuery } from "../../lib/pagination.js";
import { daySchema } from "../../lib/schemas.js";

export const listAuditSchema = z.object({
  ...pageQuery,
  from: daySchema.optional(),
  to: daySchema.optional(),
  actorId: z.uuid().optional(),
  /** First part of the action, such as "user" for user.create. */
  area: z.string().regex(/^[A-Za-z]+$/).max(40).optional(),
  targetId: z.string().max(60).optional(),
  order: z.enum(["asc", "desc"]).default("desc"),
});

export type ListAuditQuery = z.infer<typeof listAuditSchema>;

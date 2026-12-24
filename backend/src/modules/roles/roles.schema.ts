import { z } from "zod";
import { allPermissions } from "../../config/permissions.js";

export const roleSchema = z.object({
  name: z.string().trim().min(2).max(60),
  /** Sees only the dealers assigned to them or in their territories. */
  assignedOnly: z.boolean().default(false),
  permissions: z
    .array(z.enum(allPermissions))
    .min(1)
    // One fixed order without repeats, so two versions of a role are easy to compare.
    .transform((chosen) => allPermissions.filter((permission) => chosen.includes(permission))),
});

export type RoleInput = z.infer<typeof roleSchema>;

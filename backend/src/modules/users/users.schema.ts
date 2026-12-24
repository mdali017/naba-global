import { z } from "zod";
import { pageQuery } from "../../lib/pagination.js";
import { emailSchema } from "../auth/auth.schema.js";

export const userSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: emailSchema,
  roleId: z.uuid(),
  /** Where a role that is limited to assigned dealers applies. */
  territoryIds: z
    .array(z.uuid())
    .max(200)
    .default([])
    .transform((ids) => [...new Set(ids)]),
});

/** "invited" users have not chosen a password yet. */
export const userStatuses = ["active", "invited", "inactive"] as const;

export const listUsersSchema = z.object({
  ...pageQuery,
  search: z.string().trim().max(100).optional(),
  status: z.enum(userStatuses).optional(),
  roleId: z.uuid().optional(),
  sort: z.enum(["name", "role", "createdAt"]).default("name"),
  order: z.enum(["asc", "desc"]).default("asc"),
});

export type UserInput = z.infer<typeof userSchema>;
export type UserStatus = (typeof userStatuses)[number];
export type ListUsersQuery = z.infer<typeof listUsersSchema>;

import { z } from "zod";
import { optionalModules } from "../../config/permissions.js";
import { RestoreStatus } from "../../generated/prisma/enums.js";
import { pageQuery } from "../../lib/pagination.js";
import { daySchema } from "../../lib/schemas.js";
import { emailSchema } from "../auth/auth.schema.js";

const userLimit = z.number().int().min(1).max(100_000).nullable();
const name = z.string().trim().min(2).max(150);

export const planSchema = z.object({
  name: z.string().trim().min(2).max(60),
  /** null means no limit. */
  userLimit,
  disabledModules: z.array(z.enum(optionalModules)).transform((names) => [...new Set(names)]),
});

const terms = {
  planId: z.uuid().nullable(),
  /** Wins over the limit of the plan. */
  userLimit,
  /** Last paid day. null means no end. */
  paidUntil: daySchema.nullable(),
  graceDays: z.number().int().min(0).max(365),
};

export const companySchema = z.object({ name, ...terms });

export const inviteSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: emailSchema,
});

export const newCompanySchema = companySchema.extend({
  adminName: inviteSchema.shape.name,
  adminEmail: inviteSchema.shape.email,
});

export const statusSchema = z.object({ reason: z.string().trim().min(3).max(300) });

export const listCompaniesSchema = z.object({
  ...pageQuery,
  search: z.string().trim().max(100).optional(),
  status: z.enum(["ACTIVE", "SUSPENDED"]).optional(),
});

export const listActivitySchema = z.object(pageQuery);

export const listRestoresSchema = z.object({
  ...pageQuery,
  status: z.enum(RestoreStatus).optional(),
});

export type PlanInput = z.infer<typeof planSchema>;
export type CompanyInput = z.infer<typeof companySchema>;
export type NewCompanyInput = z.infer<typeof newCompanySchema>;
export type InviteInput = z.infer<typeof inviteSchema>;
export type ListCompaniesQuery = z.infer<typeof listCompaniesSchema>;
export type ListActivityQuery = z.infer<typeof listActivitySchema>;
export type ListRestoresQuery = z.infer<typeof listRestoresSchema>;

import { z } from "zod";
import { newPasswordSchema } from "../../lib/password.js";
import { emailSchema } from "../auth/auth.schema.js";

export const newCompanySchema = z.object({
  companyName: z.string().trim().min(2).max(150),
  adminName: z.string().trim().min(2).max(100),
  adminEmail: emailSchema,
  /** Without one the admin gets a link to choose it. */
  adminPassword: newPasswordSchema.optional(),
});

export type NewCompany = z.infer<typeof newCompanySchema>;

import { z } from "zod";
import { newPasswordSchema } from "../../lib/password.js";
import { emailSchema } from "../auth/auth.schema.js";

export const newCompanySchema = z.object({
  companyName: z.string().trim().min(2).max(150),
  adminName: z.string().trim().min(2).max(100),
  adminEmail: emailSchema,
  adminPassword: newPasswordSchema,
});

export type NewCompany = z.infer<typeof newCompanySchema>;

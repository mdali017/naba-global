import { z } from "zod";
import { newPasswordSchema } from "../../lib/password.js";

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254));

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
});

export type LoginInput = z.infer<typeof loginSchema>;

const linkToken = z.string().min(1).max(100);

export const passwordLinkSchema = z.object({ token: linkToken });
export const setPasswordSchema = z.object({ token: linkToken, password: newPasswordSchema });
export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: newPasswordSchema,
});

export type SetPasswordInput = z.infer<typeof setPasswordSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

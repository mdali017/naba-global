import { z } from "zod";
import { optionalModules } from "../../config/permissions.js";
import { documentTypes } from "../../config/documents.js";
import { optionalDigits, optionalEmail, optionalText } from "../../lib/schemas.js";

export const profileSchema = z.object({
  name: z.string().trim().min(2).max(150),
  address: optionalText(500),
  phone: optionalDigits(60),
  email: optionalEmail,
  website: optionalText(200),
  bin: optionalDigits(30),
  tin: optionalDigits(30),
  financialYearStart: z.number().int().min(1).max(12),
  invoiceTerms: optionalText(2000),
  documentFooter: optionalText(500),
});

export const numberingParams = z.object({ type: z.enum(documentTypes) });

export const numberingSchema = z.object({
  /** Also part of file names, so no slashes or spaces. */
  prefix: z.string().trim().max(12).regex(/^[A-Za-z0-9-]*$/),
  digits: z.number().int().min(3).max(8),
  nextNumber: z.number().int().min(1).max(99_999_999),
});

export const modulesSchema = z.object({ hidden: z.array(z.enum(optionalModules)) });

export const supportSchema = z.object({
  reason: z.string().trim().min(5).max(300),
  hours: z.number().int().min(1).max(72),
});

export type SupportInput = z.infer<typeof supportSchema>;
export type ModulesInput = z.infer<typeof modulesSchema>;
export type ProfileInput = z.infer<typeof profileSchema>;
export type NumberingInput = z.infer<typeof numberingSchema>;

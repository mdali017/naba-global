import { z } from "zod";

/** A field that may stay empty. Empty text is stored as null. */
export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => value || null);

export const optionalEmail = optionalText(254).pipe(z.email().nullable());

/** Phone numbers, BIN and TIN: digits with the usual separators. */
export const optionalDigits = (max: number) =>
  optionalText(max).pipe(z.string().regex(/^[\d\s+()/-]+$/).nullable());

/** A calendar day in Bangladesh, such as 2026-12-31. */
export const daySchema = z.iso.date();

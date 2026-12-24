import { z } from "zod";
import { today } from "./dates.js";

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

/** The day something happened, so not one in the future. */
export const pastDaySchema = daySchema.refine((day) => day <= today(), "Not in the future");

export const optionalId = z
  .uuid()
  .nullish()
  .transform((value) => value ?? null);

export const optionalDay = z
  .union([z.literal(""), daySchema])
  .nullish()
  .transform((value) => value || null);

export const reasonSchema = z.object({ reason: z.string().trim().min(3).max(300) });
export type ReasonInput = z.infer<typeof reasonSchema>;

/**
 * The app makes the id of a new document itself. It works as the idempotency key: a retry with
 * the same id finds the first document instead of making a second one.
 */
export const newId = z.uuid();

import { z } from "zod";
import { pageQuery } from "../../lib/pagination.js";
import { daySchema, optionalDigits, optionalEmail, optionalText } from "../../lib/schemas.js";

const optionalId = z.uuid().nullish().transform((value) => value ?? null);

export const employeeSchema = z.object({
  /** Empty for the next number. */
  code: optionalText(30),
  name: z.string().trim().min(2).max(100),
  designationId: optionalId,
  departmentId: optionalId,
  mobile: optionalDigits(40),
  email: optionalEmail,
  address: optionalText(500),
  joiningDate: z
    .union([z.literal(""), daySchema])
    .nullish()
    .transform((value) => value || null),
  /** The account this person signs in with. */
  userId: optionalId,
  isActive: z.boolean().default(true),
});

export const listEmployeesSchema = z.object({
  ...pageQuery,
  search: z.string().trim().max(100).optional(),
  status: z.enum(["active", "inactive"]).optional(),
  departmentId: z.uuid().optional(),
  designationId: z.uuid().optional(),
  sort: z.enum(["name", "code", "joiningDate"]).default("name"),
  order: z.enum(["asc", "desc"]).default("asc"),
  language: z.enum(["en", "bn"]).default("en"),
});

export type EmployeeInput = z.infer<typeof employeeSchema>;
export type ListEmployeesQuery = z.infer<typeof listEmployeesSchema>;

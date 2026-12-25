import { z } from "zod";
import { pageQuery } from "../../lib/pagination.js";
import { newId } from "../../lib/schemas.js";

export const listBackupsSchema = z.object({ ...pageQuery });

export const restoreRequestSchema = z.object({
  id: newId,
  reason: z.string().trim().min(5).max(300),
});

export type ListBackupsQuery = z.infer<typeof listBackupsSchema>;
export type RestoreRequestInput = z.infer<typeof restoreRequestSchema>;

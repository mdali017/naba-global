import { z } from "zod";
import { CommissionStatus, PaymentMethod } from "../../generated/prisma/enums.js";
import { pageQuery } from "../../lib/pagination.js";
import { pastDaySchema } from "../../lib/schemas.js";

export const listCommissionsSchema = z.object({
  ...pageQuery,
  search: z.string().trim().max(100).optional(),
  status: z.enum(CommissionStatus).optional(),
  dealerId: z.uuid().optional(),
  sort: z.enum(["number", "amount"]).default("number"),
  order: z.enum(["asc", "desc"]).default("desc"),
});

export const payCommissionSchema = z.object({
  date: pastDaySchema,
  method: z.enum(PaymentMethod),
  accountId: z.uuid(),
});

export type ListCommissionsQuery = z.infer<typeof listCommissionsSchema>;
export type PayCommissionInput = z.infer<typeof payCommissionSchema>;

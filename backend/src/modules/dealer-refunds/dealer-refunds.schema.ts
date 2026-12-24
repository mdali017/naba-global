import { z } from "zod";
import { DocumentStatus, PaymentMethod } from "../../generated/prisma/enums.js";
import { positiveMoneySchema } from "../../lib/money.js";
import { pageQuery } from "../../lib/pagination.js";
import { newId, optionalText, pastDaySchema } from "../../lib/schemas.js";

export const refundSchema = z.object({
  dealerId: z.uuid(),
  date: pastDaySchema,
  amount: positiveMoneySchema,
  method: z.enum(PaymentMethod),
  accountId: z.uuid(),
  reference: optionalText(100),
  reason: z.string().trim().min(3).max(300),
});

export const newRefundSchema = refundSchema.extend({ id: newId });

export const listRefundsSchema = z.object({
  ...pageQuery,
  search: z.string().trim().max(100).optional(),
  status: z.enum(DocumentStatus).optional(),
  dealerId: z.uuid().optional(),
  sort: z.enum(["date", "number"]).default("date"),
  order: z.enum(["asc", "desc"]).default("desc"),
});

export type RefundInput = z.infer<typeof refundSchema>;
export type NewRefundInput = z.infer<typeof newRefundSchema>;
export type ListRefundsQuery = z.infer<typeof listRefundsSchema>;

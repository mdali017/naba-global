import { z } from "zod";
import { DocumentStatus } from "../../generated/prisma/enums.js";
import { positiveQuantitySchema } from "../../lib/money.js";
import { pageQuery } from "../../lib/pagination.js";
import { daySchema, newId, optionalText, pastDaySchema } from "../../lib/schemas.js";

export const deliverySchema = z.object({
  orderId: z.uuid(),
  date: pastDaySchema,
  driver: optionalText(100),
  vehicle: optionalText(50),
  contact: optionalText(40),
  note: optionalText(1000),
  lines: z
    .array(z.object({ orderLineId: z.uuid(), quantity: positiveQuantitySchema }))
    .min(1)
    .max(200)
    .refine((lines) => new Set(lines.map((line) => line.orderLineId)).size === lines.length),
});

export const newDeliverySchema = deliverySchema.extend({ id: newId });

export const listDeliveriesSchema = z.object({
  ...pageQuery,
  search: z.string().trim().max(100).optional(),
  status: z.enum(DocumentStatus).optional(),
  dealerId: z.uuid().optional(),
  from: daySchema.optional(),
  to: daySchema.optional(),
  sort: z.enum(["date", "number"]).default("date"),
  order: z.enum(["asc", "desc"]).default("desc"),
});

export type DeliveryInput = z.infer<typeof deliverySchema>;
export type NewDeliveryInput = z.infer<typeof newDeliverySchema>;
export type ListDeliveriesQuery = z.infer<typeof listDeliveriesSchema>;

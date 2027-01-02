import { z } from "zod";
import { OrderStatus, PaymentMethod } from "../../generated/prisma/enums.js";
import {
  costSchema,
  moneySchema,
  positiveMoneySchema,
  positiveQuantitySchema,
} from "../../lib/money.js";
import { pageQuery } from "../../lib/pagination.js";
import { daySchema, newId, optionalDay, optionalText, pastDaySchema } from "../../lib/schemas.js";

const lineSchema = z.object({
  itemId: z.uuid(),
  unitId: z.uuid(),
  quantity: positiveQuantitySchema,
  unitCost: costSchema,
  /** For the whole line. */
  discount: moneySchema.default("0"),
  /** Percent, as on the supplier's offer. */
  taxRate: moneySchema.refine((value) => Number(value) <= 100).default("0"),
});

export const orderSchema = z.object({
  supplierId: z.uuid(),
  date: pastDaySchema,
  expectedDate: optionalDay,
  landedCost: moneySchema.default("0"),
  note: optionalText(1000),
  lines: z
    .array(lineSchema)
    .min(1)
    .max(200)
    .refine((lines) => new Set(lines.map((line) => line.itemId)).size === lines.length),
});

export const newOrderSchema = orderSchema.extend({ id: newId });

export const directPaymentSchema = z.object({
  amount: positiveMoneySchema,
  method: z.enum(PaymentMethod),
  accountId: z.uuid(),
  reference: optionalText(100),
  date: pastDaySchema.optional(),
  note: optionalText(1000),
});

export const newDirectPurchaseSchema = orderSchema.extend({
  id: newId,
  invoiceNumber: optionalText(100),
  payment: directPaymentSchema.optional(),
});

export const payPurchaseSchema = directPaymentSchema.extend({ id: newId });

export const purchasePaymentStatuses = ["PAID", "PARTIAL", "DUE", "CANCELLED"] as const;
export type PurchasePaymentStatus = (typeof purchasePaymentStatuses)[number];

export const listOrdersSchema = z.object({
  ...pageQuery,
  search: z.string().trim().max(100).optional(),
  status: z.enum(OrderStatus).optional(),
  paymentStatus: z.enum(purchasePaymentStatuses).optional(),
  /** Orders that goods can still be received for. */
  open: z.enum(["true"]).optional(),
  supplierId: z.uuid().optional(),
  from: daySchema.optional(),
  to: daySchema.optional(),
  sort: z.enum(["date", "number"]).default("date"),
  order: z.enum(["asc", "desc"]).default("desc"),
  language: z.enum(["en", "bn"]).default("en"),
});

export type OrderInput = z.infer<typeof orderSchema>;
export type NewOrderInput = z.infer<typeof newOrderSchema>;
export type NewDirectPurchaseInput = z.infer<typeof newDirectPurchaseSchema>;
export type PayPurchaseInput = z.infer<typeof payPurchaseSchema>;
export type ListOrdersQuery = z.infer<typeof listOrdersSchema>;

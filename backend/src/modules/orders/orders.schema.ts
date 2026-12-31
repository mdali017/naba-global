import { z } from "zod";
import { PaymentMethod, SalesOrderStatus } from "../../generated/prisma/enums.js";
import { moneySchema, positiveMoneySchema, positiveQuantitySchema } from "../../lib/money.js";
import { pageQuery } from "../../lib/pagination.js";
import {
  daySchema,
  newId,
  optionalDay,
  optionalId,
  optionalText,
  pastDaySchema,
} from "../../lib/schemas.js";

const optionalMoney = z
  .union([z.literal(""), moneySchema])
  .nullish()
  .transform((value) => value || null);

const lineSchema = z.object({
  itemId: z.uuid(),
  unitId: z.uuid(),
  quantity: positiveQuantitySchema,
  /** Empty for the price on the list. Whoever approves the order sees when it is another one. */
  unitPrice: optionalMoney,
  /** By hand, for the whole line. */
  discount: moneySchema.default("0"),
});

export const orderSchema = z.object({
  dealerId: z.uuid(),
  salesExecutiveId: optionalId,
  date: pastDaySchema,
  deliveryDate: optionalDay,
  /** Empty for the dealer's own. */
  deliveryAddress: optionalText(500),
  /** Empty for the dealer's own. */
  paymentDays: z.number().int().min(0).max(3650).nullish(),
  /** By hand, for the whole order. */
  discount: moneySchema.default("0"),
  transportCharge: moneySchema.default("0"),
  note: optionalText(1000),
  lines: z
    .array(lineSchema)
    .min(1)
    .max(200)
    .refine((lines) => new Set(lines.map((line) => line.itemId)).size === lines.length),
});

const orderPaymentSchema = z
  .object({
    amount: positiveMoneySchema,
    method: z.enum(PaymentMethod),
    accountId: z.uuid(),
    reference: optionalText(100),
    chequeDate: optionalDay,
    bankName: optionalText(100),
  })
  .refine((payment) => payment.method !== "CHEQUE" || payment.reference, {
    path: ["reference"],
  });

export const newOrderSchema = orderSchema.extend({
  id: newId,
  payment: orderPaymentSchema.optional(),
});

export const approveSchema = z.object({
  /** Needed when the order goes against the credit rules. */
  overrideReason: z.string().trim().min(3).max(300).optional(),
});

export const orderDisplayStatuses = ["PROCESSING", "COMPLETE", "CANCELLED"] as const;
export type OrderDisplayStatus = (typeof orderDisplayStatuses)[number];
const orderFilterStatuses = [...Object.values(SalesOrderStatus), "PROCESSING", "COMPLETE"] as const;

export const listOrdersSchema = z.object({
  ...pageQuery,
  search: z.string().trim().max(100).optional(),
  status: z.enum(orderFilterStatuses).optional(),
  /** Orders that can still be delivered. */
  open: z.enum(["true"]).optional(),
  dealerId: z.uuid().optional(),
  from: daySchema.optional(),
  to: daySchema.optional(),
  sort: z.enum(["date", "number", "total"]).default("date"),
  order: z.enum(["asc", "desc"]).default("desc"),
  language: z.enum(["en", "bn"]).default("en"),
});

export type OrderInput = z.infer<typeof orderSchema>;
export type NewOrderInput = z.infer<typeof newOrderSchema>;
export type ApproveInput = z.infer<typeof approveSchema>;
export type ListOrdersQuery = z.infer<typeof listOrdersSchema>;

import { z } from "zod";
import { MasterKind } from "../../generated/prisma/enums.js";

/** Names in the API, such as /masters/unit. */
export const masterKinds = [
  "category",
  "brand",
  "size",
  "shade",
  "unit",
  "price_list",
  "territory",
  "department",
  "designation",
] as const;
export type MasterKindName = (typeof masterKinds)[number];

export const toKind = (name: MasterKindName) => name.toUpperCase() as MasterKind;

export const kindParams = z.object({ kind: z.enum(masterKinds) });
export const kindIdParams = kindParams.extend({ id: z.uuid() });

export const masterSchema = z.object({
  name: z.string().trim().min(1).max(80),
  isActive: z.boolean().default(true),
});

export type MasterInput = z.infer<typeof masterSchema>;

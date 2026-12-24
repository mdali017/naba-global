import { AppError, type ErrorCode } from "../lib/errors.js";
import type { Db } from "../lib/prisma.js";

/** An error about one item of a document, with its name, so the screen can say which one. */
export async function itemError(
  db: Db,
  companyId: string,
  itemId: string,
  code: ErrorCode,
  message: string,
  details: Record<string, string> = {},
) {
  const item = await db.item.findFirst({
    where: { companyId, id: itemId },
    select: { name: true, sku: true },
  });
  return new AppError(409, code, message, {
    itemId,
    item: item ? `${item.name} (${item.sku})` : itemId,
    ...details,
  });
}

import type { ItemType } from "../../generated/prisma/enums.js";
import { AppError } from "../../lib/errors.js";
import { Decimal } from "../../lib/money.js";
import type { Db } from "../../lib/prisma.js";

export type ItemInfo = { id: string; name: string; type: ItemType; defaultCost: Decimal };

/**
 * Looks up the items of a document. Items must be active and of one of the given types, and an
 * item can only be used in its stock unit or in one of its other units.
 */
export async function loadItems(
  db: Db,
  companyId: string,
  lines: { itemId: string; unitId?: string }[],
  types?: readonly ItemType[],
) {
  const rows = await db.item.findMany({
    where: { companyId, id: { in: lines.map((line) => line.itemId) }, isActive: true },
    select: {
      id: true,
      name: true,
      type: true,
      unitId: true,
      defaultCost: true,
      units: { select: { unitId: true, factor: true } },
    },
  });
  const items = new Map(rows.map((row) => [row.id, row]));
  const factors = lines.map(({ itemId, unitId }) => {
    const item = items.get(itemId);
    if (!item || (types && !types.includes(item.type))) {
      throw new AppError(422, "VALIDATION_FAILED", "An item cannot be used here", { itemId });
    }
    if (!unitId || unitId === item.unitId) return new Decimal(1);
    const other = item.units.find((unit) => unit.unitId === unitId);
    if (!other) {
      throw new AppError(422, "VALIDATION_FAILED", "Not a unit of this item", { itemId });
    }
    return new Decimal(other.factor);
  });
  const infos = new Map<string, ItemInfo>(
    rows.map(({ id, name, type, defaultCost }) => [
      id,
      { id, name, type, defaultCost: new Decimal(defaultCost) },
    ]),
  );
  return { items: infos, /** Stock units per unit of each line, in the order given. */ factors };
}

/** Types of items that are already in a document, also when they were switched off since. */
export async function loadTypes(db: Db, companyId: string, itemIds: string[]) {
  const rows = await db.item.findMany({
    where: { companyId, id: { in: itemIds } },
    select: { id: true, type: true },
  });
  return new Map(rows.map((row) => [row.id, row.type]));
}

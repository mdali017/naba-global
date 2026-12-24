import { fromDate, toDate } from "../lib/dates.js";
import { AppError } from "../lib/errors.js";
import { Decimal, type DecimalValue, moneyText, quantityText, roundMoney } from "../lib/money.js";
import type { Db } from "../lib/prisma.js";
import { type Actor, assertOpen } from "./ledger.service.js";

export type StockMove = {
  itemId: string;
  /** Such as "opening", "receipt" or "delivery". */
  kind: string;
  /** Always more than zero. */
  quantity: DecimalValue;
} & (
  | { direction: "in"; /** What this quantity cost in total. */ value: DecimalValue }
  | { direction: "out" }
);

type Source = { date: string; sourceType: string; sourceId: string };

type Balance = { quantity: Decimal; value: Decimal; reserved: Decimal; lastMovement: string | null };

/** The company's only location so far. */
async function defaultLocation(db: Db, companyId: string) {
  const { id } = await db.location.upsert({
    where: { companyId_name: { companyId, name: "Factory" } },
    create: { companyId, name: "Factory", isDefault: true },
    update: {},
    select: { id: true },
  });
  return id;
}

/** Reads the balance and makes everyone else who needs this item wait until we are done. */
async function lockBalance(db: Db, companyId: string, itemId: string, locationId: string) {
  await db.$executeRaw`
    INSERT INTO erp.stock_balances (company_id, item_id, location_id, last_movement)
    VALUES (${companyId}::uuid, ${itemId}::uuid, ${locationId}::uuid, '0001-01-01')
    ON CONFLICT DO NOTHING`;
  const [row] = await db.$queryRaw<
    { quantity: string; value: string; reserved: string; lastMovement: Date }[]
  >`
    SELECT quantity::text, value::text, reserved::text, last_movement AS "lastMovement"
    FROM erp.stock_balances
    WHERE company_id = ${companyId}::uuid AND item_id = ${itemId}::uuid
      AND location_id = ${locationId}::uuid
    FOR UPDATE`;
  const last = fromDate(row!.lastMovement);
  return {
    quantity: new Decimal(row!.quantity),
    value: new Decimal(row!.value),
    reserved: new Decimal(row!.reserved),
    lastMovement: last === "0001-01-01" ? null : last,
  } satisfies Balance;
}

/** Cost at the weighted average. Taking everything takes the whole value, so no cent stays behind. */
function costOf(balance: Balance, quantity: Decimal) {
  if (quantity.equals(balance.quantity)) return balance.value;
  return roundMoney(balance.value.times(quantity).dividedBy(balance.quantity));
}

/**
 * The only place where stock changes. Call it in the transaction that saves the document and its
 * journal. Returns what each move was worth, in the order given.
 */
export async function moveStock(db: Db, actor: Actor, source: Source, moves: StockMove[]) {
  const { companyId, userId } = actor;
  const { date, sourceType, sourceId } = source;
  await assertOpen(db, companyId, date);
  const locationId = await defaultLocation(db, companyId);

  const values = new Map<StockMove, Decimal>();
  // Always in the same order, so two documents with the same items cannot block each other.
  for (const move of [...moves].sort((a, b) => a.itemId.localeCompare(b.itemId))) {
    const quantity = new Decimal(move.quantity);
    if (quantity.lte(0)) throw new Error("A stock move needs a quantity above zero");

    const balance = await lockBalance(db, companyId, move.itemId, locationId);
    if (balance.lastMovement && date < balance.lastMovement) {
      throw new AppError(409, "BACKDATED", "This item already has a later movement", {
        itemId: move.itemId,
        lastMovement: balance.lastMovement,
      });
    }
    const available = balance.quantity.minus(balance.reserved);
    if (move.direction === "out" && quantity.gt(available)) {
      throw new AppError(409, "INSUFFICIENT_STOCK", "Not enough stock", {
        itemId: move.itemId,
        available: quantityText(available),
      });
    }

    const value = move.direction === "in" ? roundMoney(move.value) : costOf(balance, quantity);
    const sign = move.direction === "in" ? 1 : -1;
    await db.stockMovement.create({
      data: {
        companyId,
        itemId: move.itemId,
        locationId,
        date: toDate(date),
        kind: move.kind,
        quantity: quantityText(quantity.times(sign)),
        value: moneyText(value.times(sign)),
        sourceType,
        sourceId,
        createdBy: userId,
      },
    });
    await db.stockBalance.update({
      where: { companyId_itemId_locationId: { companyId, itemId: move.itemId, locationId } },
      data: {
        quantity: quantityText(balance.quantity.plus(quantity.times(sign))),
        value: moneyText(balance.value.plus(value.times(sign))),
        lastMovement: toDate(date),
      },
    });
    values.set(move, value);
  }
  return moves.map((move) => values.get(move)!);
}

export type ItemStock = { quantity: Decimal; reserved: Decimal; available: Decimal; value: Decimal };

/** Current stock over all locations. Items that never moved are not in the map. */
export async function itemStock(db: Db, companyId: string, itemIds: string[]) {
  const rows = await db.stockBalance.groupBy({
    by: ["itemId"],
    where: { companyId, itemId: { in: itemIds } },
    _sum: { quantity: true, reserved: true, value: true },
  });
  return new Map<string, ItemStock>(
    rows.map(({ itemId, _sum }) => {
      const quantity = new Decimal(_sum.quantity ?? 0);
      const reserved = new Decimal(_sum.reserved ?? 0);
      return [
        itemId,
        {
          quantity,
          reserved,
          available: quantity.minus(reserved),
          value: new Decimal(_sum.value ?? 0),
        },
      ];
    }),
  );
}

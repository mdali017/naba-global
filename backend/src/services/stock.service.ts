import { fromDate, toDate } from "../lib/dates.js";
import type { ErrorCode } from "../lib/errors.js";
import { Decimal, type DecimalValue, moneyText, quantityText, roundMoney } from "../lib/money.js";
import type { Db } from "../lib/prisma.js";
import { itemError } from "./item-error.js";
import { type Actor, assertOpen } from "./ledger.service.js";

export type StockMove = {
  itemId: string;
  /** Such as "opening", "receipt" or "delivery". */
  kind: string;
  /** Always more than zero, in the stock unit of the item. */
  quantity: DecimalValue;
  reversalOf?: string;
} & (
  | { direction: "in"; /** What this quantity cost in total. */ value: DecimalValue }
  /** Found when counting: worth the average, or this unit cost when there was no stock. */
  | { direction: "in"; averageOr: DecimalValue }
  | {
      direction: "out";
      /** What it cost when it came in, for goods that go back. Left out, it is the average. */
      originalValue?: DecimalValue;
      /** Refuse when the original value cannot be taken out exactly. */
      exact?: boolean;
      /** These goods were reserved for the order that is delivered now. */
      reserved?: boolean;
    }
);

type Source = { date: string; sourceType: string; sourceId: string; sourceNumber?: string };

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

/** Nothing when the original value has to be taken out exactly and is not there any more. */
function valueOf(balance: Balance, quantity: Decimal, move: StockMove) {
  if (move.direction === "in") {
    if ("value" in move) return roundMoney(move.value);
    return balance.quantity.isZero()
      ? roundMoney(quantity.times(move.averageOr))
      : roundMoney(balance.value.times(quantity).dividedBy(balance.quantity));
  }
  if (move.originalValue === undefined) return costOf(balance, quantity);

  const wanted = roundMoney(move.originalValue);
  const possible = quantity.equals(balance.quantity)
    ? balance.value
    : Decimal.min(wanted, balance.value);
  return move.exact && !possible.equals(wanted) ? undefined : possible;
}

/**
 * The only place where stock changes. Call it in the transaction that saves the document and its
 * journal. Returns what each move was worth, in the order given.
 */
export async function moveStock(db: Db, actor: Actor, source: Source, moves: StockMove[]) {
  const { companyId, userId } = actor;
  const { date, sourceType, sourceId, sourceNumber } = source;
  await assertOpen(db, companyId, date);
  const locationId = await defaultLocation(db, companyId);
  const fail = (move: StockMove, code: ErrorCode, message: string, details?: Record<string, string>) =>
    itemError(db, companyId, move.itemId, code, message, details);

  const values = new Map<StockMove, Decimal>();
  // Always in the same order, so two documents with the same items cannot block each other.
  for (const move of [...moves].sort((a, b) => a.itemId.localeCompare(b.itemId))) {
    const quantity = new Decimal(move.quantity);
    if (quantity.lte(0)) throw new Error("A stock move needs a quantity above zero");

    const balance = await lockBalance(db, companyId, move.itemId, locationId);
    if (balance.lastMovement && date < balance.lastMovement) {
      throw await fail(move, "BACKDATED", "This item already has a later movement", {
        lastMovement: balance.lastMovement,
      });
    }
    const released = move.direction === "out" && move.reserved ? quantity : new Decimal(0);
    const reserved = balance.reserved.minus(released);
    const available = balance.quantity.minus(reserved);
    if (move.direction === "out" && quantity.gt(available)) {
      throw await fail(move, "INSUFFICIENT_STOCK", "Not enough stock", {
        available: quantityText(available),
      });
    }

    const value = valueOf(balance, quantity, move);
    if (!value) throw await fail(move, "DEPENDS_ON_LATER", "Later movements used this stock");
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
        sourceNumber,
        reversalOfId: move.reversalOf,
        createdBy: userId,
      },
    });
    await db.stockBalance.update({
      where: { companyId_itemId_locationId: { companyId, itemId: move.itemId, locationId } },
      data: {
        quantity: quantityText(balance.quantity.plus(quantity.times(sign))),
        value: moneyText(balance.value.plus(value.times(sign))),
        reserved: quantityText(reserved),
        lastMovement: toDate(date),
      },
    });
    values.set(move, value);
  }
  return moves.map((move) => values.get(move)!);
}

/**
 * Undoes all movements of a document at the value they had. Refused when the goods or their value
 * are not there any more, because something later was based on them.
 */
export async function reverseStock(db: Db, actor: Actor, source: Source) {
  const { companyId } = actor;
  const { sourceType, sourceId } = source;
  const movements = await db.stockMovement.findMany({
    where: { companyId, sourceType, sourceId, reversalOfId: null, reversedBy: null },
    select: { id: true, itemId: true, kind: true, quantity: true, value: true },
  });
  const moves = movements.map(({ id, itemId, kind, quantity, value }): StockMove => {
    const move = { itemId, kind, quantity: quantity.abs(), reversalOf: id };
    return quantity.isNegative()
      ? { ...move, direction: "in", value: value.abs() }
      : { ...move, direction: "out", originalValue: value, exact: true };
  });
  await moveStock(db, actor, source, moves);
}

/**
 * Keeps stock for an order, or with "release" gives it free again. Reserved goods can only leave
 * through a delivery of that order.
 */
export async function reserveStock(
  db: Db,
  { companyId }: Actor,
  lines: { itemId: string; quantity: DecimalValue }[],
  change: "reserve" | "release",
) {
  const locationId = await defaultLocation(db, companyId);
  for (const { itemId, quantity } of [...lines].sort((a, b) => a.itemId.localeCompare(b.itemId))) {
    if (new Decimal(quantity).isZero()) continue;
    const balance = await lockBalance(db, companyId, itemId, locationId);
    const available = balance.quantity.minus(balance.reserved);
    if (change === "reserve" && available.lt(quantity)) {
      throw await itemError(db, companyId, itemId, "INSUFFICIENT_STOCK", "Not enough stock", {
        available: quantityText(available),
      });
    }
    const reserved =
      change === "reserve" ? balance.reserved.plus(quantity) : balance.reserved.minus(quantity);
    await db.stockBalance.update({
      where: { companyId_itemId_locationId: { companyId, itemId, locationId } },
      data: { reserved: quantityText(reserved) },
    });
  }
}

/** Average cost per stock unit now, or the item's usual cost when there is no stock. */
export const averageCost = (stock: ItemStock | undefined, usual: DecimalValue) =>
  stock && stock.quantity.gt(0) ? stock.value.dividedBy(stock.quantity) : new Decimal(usual);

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

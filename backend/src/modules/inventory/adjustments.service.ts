import type { Prisma } from "../../generated/prisma/client.js";
import { fromDate, toDate, today } from "../../lib/dates.js";
import { AppError } from "../../lib/errors.js";
import { costText, Decimal, moneyText, quantityText, sum } from "../../lib/money.js";
import { pageMeta, toSkipTake } from "../../lib/pagination.js";
import { type Db, prisma } from "../../lib/prisma.js";
import { auditChange, type RequestMeta } from "../../services/audit.service.js";
import { createOnce, documentNotFound, lockDocument } from "../../services/document.service.js";
import { itemError } from "../../services/item-error.js";
import { postJournal, reverseSource } from "../../services/ledger.service.js";
import { itemStock, moveStock, reverseStock, type StockMove } from "../../services/stock.service.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { stockLines } from "../goods-receipts/goods-receipts.service.js";
import { loadItems } from "../products/item-units.js";
import type {
  AdjustmentInput,
  ListAdjustmentsQuery,
  NewAdjustmentInput,
  SetStockInput,
} from "./inventory.schema.js";

const kind = "stockAdjustment";
const seesCost = (auth: AuthContext) => auth.permissions.includes("cost.view");

const listFields = {
  id: true,
  number: true,
  type: true,
  date: true,
  reason: true,
  status: true,
  lines: { select: { value: true } },
} satisfies Prisma.StockAdjustmentSelect;

export async function listAdjustments(auth: AuthContext, query: ListAdjustmentsQuery) {
  const { search, type, status, from, to, sort, order } = query;
  const contains = { contains: search, mode: "insensitive" } as const;
  const where: Prisma.StockAdjustmentWhereInput = {
    companyId: auth.companyId,
    type,
    status,
    date: { gte: from && toDate(from), lte: to && toDate(to) },
    OR: search ? [{ number: contains }, { reason: contains }] : undefined,
  };
  const [rows, total] = await Promise.all([
    prisma.stockAdjustment.findMany({
      where,
      select: listFields,
      orderBy: [{ [sort]: order }, { number: order }],
      ...toSkipTake(query),
    }),
    prisma.stockAdjustment.count({ where }),
  ]);
  const data = rows.map(({ lines, date, ...row }) => ({
    ...row,
    date: fromDate(date),
    items: lines.length,
    ...(seesCost(auth) && { value: moneyText(sum(lines.map((line) => line.value))) }),
  }));
  return { data, meta: pageMeta(query, total) };
}

export async function getAdjustment(auth: AuthContext, id: string) {
  const row = await prisma.stockAdjustment.findFirst({
    where: { companyId: auth.companyId, id },
    select: {
      ...listFields,
      lines: {
        select: {
          id: true,
          quantity: true,
          systemQuantity: true,
          unitCost: true,
          value: true,
          item: { select: { id: true, sku: true, name: true, unit: { select: { name: true } } } },
        },
        orderBy: { item: { name: "asc" } },
      },
    },
  });
  if (!row) throw documentNotFound();
  const { lines, date, ...rest } = row;
  const withCost = seesCost(auth);
  return {
    ...rest,
    date: fromDate(date),
    ...(withCost && { value: moneyText(sum(lines.map((line) => line.value))) }),
    lines: lines.map(({ quantity, systemQuantity, unitCost, value, ...line }) => ({
      ...line,
      quantity: quantityText(quantity),
      systemQuantity: systemQuantity && quantityText(systemQuantity),
      difference:
        systemQuantity && quantityText(new Decimal(quantity).minus(systemQuantity)),
      ...(withCost && { unitCost: unitCost && costText(unitCost), value: moneyText(value) }),
    })),
  };
}

/** Opening stock sets what things are worth, so not everyone who counts may enter it. */
function assertMayUse(auth: AuthContext, input: AdjustmentInput) {
  if (input.type !== "OPENING") return;
  if (seesCost(auth) && auth.permissions.includes("inventory.approve")) return;
  throw new AppError(403, "FORBIDDEN", "Needs permission cost.view and inventory.approve");
}

/** For a count, what the system says now is kept with it. */
async function toLines(db: Db, companyId: string, adjustmentId: string, input: AdjustmentInput) {
  const { type, lines } = input;
  const ids = lines.map((line) => line.itemId);
  await loadItems(db, companyId, lines);
  const stock = type === "COUNT" ? await itemStock(db, companyId, ids) : null;
  return lines.map(({ itemId, quantity, unitCost }) => ({
    companyId,
    adjustmentId,
    itemId,
    quantity,
    systemQuantity: stock && quantityText(stock.get(itemId)?.quantity ?? 0),
    unitCost: type === "OPENING" ? unitCost : null,
  }));
}

const toHeader = ({ type, date, reason }: AdjustmentInput) => ({ type, reason, date: toDate(date) });
const summary = ({ type, date, lines }: AdjustmentInput) => ({ type, date, lines: lines.length });

export function createAdjustment(
  auth: AuthContext,
  { id, ...input }: NewAdjustmentInput,
  meta: RequestMeta,
) {
  assertMayUse(auth, input);
  const { companyId, userId } = auth;
  return createOnce(kind, auth, meta, id, async (tx, number) => {
    await tx.stockAdjustment.create({
      data: { id, companyId, number, createdBy: userId, ...toHeader(input) },
    });
    await tx.stockAdjustmentLine.createMany({ data: await toLines(tx, companyId, id, input) });
    return summary(input);
  });
}

export async function updateAdjustment(
  auth: AuthContext,
  id: string,
  input: AdjustmentInput,
  meta: RequestMeta,
) {
  assertMayUse(auth, input);
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    const { number } = await lockDocument(tx, kind, companyId, id, "DRAFT");
    await tx.stockAdjustment.update({
      where: { companyId_id: { companyId, id } },
      data: toHeader(input),
    });
    await tx.stockAdjustmentLine.deleteMany({ where: { companyId, adjustmentId: id } });
    await tx.stockAdjustmentLine.createMany({ data: await toLines(tx, companyId, id, input) });
    await auditChange(tx, auth, meta, {
      action: `${kind}.update`,
      targetType: kind,
      targetId: id,
      after: { name: number, ...summary(input) },
    });
  });
}

type Step = "submit" | "send_back" | "cancel";
const steps = {
  submit: { from: ["DRAFT"], to: "PENDING" },
  send_back: { from: ["PENDING"], to: "DRAFT" },
  cancel: { from: ["DRAFT"], to: "CANCELLED" },
} as const;

export async function moveAdjustment(
  auth: AuthContext,
  id: string,
  step: Step,
  reason: string | undefined,
  meta: RequestMeta,
) {
  const { companyId } = auth;
  const { from, to } = steps[step];
  await prisma.$transaction(async (tx) => {
    const { number } = await lockDocument(tx, kind, companyId, id, ...from);
    await tx.stockAdjustment.update({
      where: { companyId_id: { companyId, id } },
      data: { status: to },
    });
    await auditChange(tx, auth, meta, {
      action: `${kind}.${step}`,
      targetType: kind,
      targetId: id,
      after: { name: number, status: to },
      reason,
    });
  });
}

/** One opening per item. After a reversal it can be entered again. */
async function assertNoOpening(db: Db, companyId: string, itemIds: string[]) {
  const earlier = await db.stockMovement.findFirst({
    where: {
      companyId,
      itemId: { in: itemIds },
      kind: "opening",
      reversalOfId: null,
      reversedBy: null,
    },
    select: { itemId: true },
  });
  if (earlier) {
    const message = "This item has its opening stock";
    throw await itemError(db, companyId, earlier.itemId, "OPENING_EXISTS", message);
  }
}

/** Moves the stock and books what it was worth. Also used by the import of opening stock. */
export async function postAdjustmentLines(
  db: Db,
  auth: AuthContext,
  document: { id: string; number: string; type: AdjustmentInput["type"]; date: string },
) {
  const { companyId } = auth;
  const { id, number, type, date } = document;
  const lines = await db.stockAdjustmentLine.findMany({
    where: { companyId, adjustmentId: id },
    select: {
      id: true,
      itemId: true,
      quantity: true,
      systemQuantity: true,
      unitCost: true,
      item: { select: { defaultCost: true } },
    },
  });
  if (type === "OPENING") {
    await assertNoOpening(
      db,
      companyId,
      lines.map((line) => line.itemId),
    );
  }

  const changes = lines.flatMap((line) => {
    const { itemId } = line;
    const quantity = new Decimal(line.quantity);
    const cost = new Decimal(line.unitCost ?? 0);
    let move: StockMove | null;
    if (type === "OPENING") {
      move = { itemId, kind: "opening", direction: "in", quantity, value: quantity.times(cost) };
    } else if (type === "WRITE_OFF") {
      move = { itemId, kind: "write_off", direction: "out", quantity };
    } else {
      // Stock may have moved since the count, so the difference is posted and not the count itself.
      const difference = quantity.minus(line.systemQuantity ?? 0);
      const base = { itemId, kind: "count", quantity: difference.abs() };
      if (difference.isZero()) move = null;
      else if (difference.isNegative()) move = { ...base, direction: "out" };
      else if (line.unitCost !== null) {
        move = { ...base, direction: "in", value: difference.times(cost) };
      } else move = { ...base, direction: "in", averageOr: line.item.defaultCost };
    }
    return move ? [{ lineId: line.id, itemId, move }] : [];
  });
  if (changes.length === 0) return;

  const source = { date, sourceType: kind, sourceId: id, sourceNumber: number };
  const values = await moveStock(
    db,
    auth,
    source,
    changes.map((change) => change.move),
  );
  const signed = changes.map(({ lineId, itemId, move }, index) => ({
    lineId,
    itemId,
    value: move.direction === "in" ? values[index]! : values[index]!.negated(),
  }));
  for (const { lineId, value } of signed) {
    await db.stockAdjustmentLine.update({
      where: { id: lineId, companyId },
      data: { value: moneyText(value) },
    });
  }

  const against = type === "OPENING" ? "openingBalances" : "stockLosses";
  // Gains and losses each on their own side, so a count shows both in the books.
  const side = async (positive: boolean) => {
    const rows = signed.filter(({ value }) => (positive ? value.gt(0) : value.lt(0)));
    return stockLines(
      db,
      companyId,
      rows.map(({ itemId, value }) => ({ itemId, value: value.abs() })),
    );
  };
  const [gains, losses] = [await side(true), await side(false)];
  if (gains.length + losses.length === 0) return;
  await postJournal(db, auth, {
    ...source,
    event: "post",
    lines: [
      ...gains.map(({ account, value }) => ({ account, debit: value })),
      { account: against, credit: sum(gains.map((row) => row.value)) },
      { account: against, debit: sum(losses.map((row) => row.value)) },
      ...losses.map(({ account, value }) => ({ account, credit: value })),
    ],
  });
}

export async function approveAdjustment(auth: AuthContext, id: string, meta: RequestMeta) {
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    const { number } = await lockDocument(tx, kind, companyId, id, "PENDING");
    const { type, date } = await tx.stockAdjustment.findUniqueOrThrow({
      where: { companyId_id: { companyId, id } },
      select: { type: true, date: true },
    });
    await postAdjustmentLines(tx, auth, { id, number, type, date: fromDate(date) });
    await tx.stockAdjustment.update({
      where: { companyId_id: { companyId, id } },
      data: { status: "POSTED" },
    });
    await auditChange(tx, auth, meta, {
      action: `${kind}.approve`,
      targetType: kind,
      targetId: id,
      after: { name: number, type },
    });
  });
}

export async function reverseAdjustment(
  auth: AuthContext,
  id: string,
  reason: string,
  meta: RequestMeta,
) {
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    const { number } = await lockDocument(tx, kind, companyId, id, "POSTED");
    const source = { sourceType: kind, sourceId: id };
    await reverseStock(tx, auth, { ...source, date: today(), sourceNumber: number });
    await reverseSource(tx, auth, source, { date: today(), reason });
    await tx.stockAdjustment.update({
      where: { companyId_id: { companyId, id } },
      data: { status: "REVERSED" },
    });
    await auditChange(tx, auth, meta, {
      action: `${kind}.reverse`,
      targetType: kind,
      targetId: id,
      before: { name: number },
      reason,
    });
  });
}

/**
 * Sets one item's stock quantity directly from the Inventory page by posting a real,
 * balanced StockAdjustment (OPENING when starting from zero without a prior opening;
 * COUNT otherwise). Preserves reservations, weighted average cost, journals, and audit log.
 */
export async function setStock(
  auth: AuthContext,
  { id, itemId, quantity, unitCost, reason }: SetStockInput,
  meta: RequestMeta,
) {
  if (!auth.permissions.includes("inventory.create") || !auth.permissions.includes("inventory.approve")) {
    throw new AppError(403, "FORBIDDEN", "Needs permission inventory.create and inventory.approve");
  }
  const { companyId, userId } = auth;
  const target = new Decimal(quantity);
  const existing = await prisma.stockAdjustment.findFirst({
    where: { companyId, id },
    select: { id: true, number: true },
  });
  if (existing) return { id: existing.id, number: existing.number, changed: true };

  const currentBefore = (await itemStock(prisma, companyId, [itemId])).get(itemId)?.quantity ?? new Decimal(0);
  if (target.eq(currentBefore)) {
    if (unitCost !== undefined && seesCost(auth)) {
      await prisma.$transaction(async (tx) => {
        await loadItems(tx, companyId, [{ itemId }]);
        const item = await tx.item.findUniqueOrThrow({
          where: { companyId_id: { companyId, id: itemId } },
          select: { name: true, defaultCost: true },
        });
        if (!new Decimal(item.defaultCost).eq(unitCost)) {
          await tx.item.update({
            where: { companyId_id: { companyId, id: itemId } },
            data: { defaultCost: costText(unitCost) },
          });
          await tx.itemPrice.create({
            data: {
              companyId,
              itemId,
              kind: "COST",
              price: costText(unitCost),
              changedBy: userId,
            },
          });
          await auditChange(tx, auth, meta, {
            action: "product.update",
            targetType: "product",
            targetId: itemId,
            before: { name: item.name, defaultCost: costText(item.defaultCost) },
            after: { name: item.name, defaultCost: costText(unitCost) },
            reason,
          });
        }
      });
      return { id: null, number: null, changed: true };
    }
    return { id: null, number: null, changed: false };
  }

  const created = await createOnce(kind, auth, meta, id, async (tx, number) => {
    await loadItems(tx, companyId, [{ itemId }]);
    const { name: itemName, defaultCost } = await tx.item.findUniqueOrThrow({
      where: { companyId_id: { companyId, id: itemId } },
      select: { name: true, defaultCost: true },
    });
    const stock = await itemStock(tx, companyId, [itemId]);
    const current = stock.get(itemId)?.quantity ?? new Decimal(0);
    const priorOpening = await tx.stockMovement.findFirst({
      where: {
        companyId,
        itemId,
        kind: "opening",
        reversalOfId: null,
        reversedBy: null,
      },
      select: { id: true },
    });
    const isGain = target.gt(current);
    const useOpening = !priorOpening && current.isZero() && target.gt(0) && seesCost(auth);
    const type: AdjustmentInput["type"] = useOpening ? "OPENING" : "COUNT";
    const date = today();
    // If a new manufacturing cost is provided on stock-in, use it and update the product's cost;
    // otherwise inherit the product's previous manufacturing cost.
    const nextDefault = seesCost(auth) && unitCost !== undefined ? new Decimal(unitCost) : null;
    if (nextDefault && !new Decimal(defaultCost).eq(nextDefault)) {
      await tx.item.update({
        where: { companyId_id: { companyId, id: itemId } },
        data: { defaultCost: costText(nextDefault) },
      });
      await tx.itemPrice.create({
        data: {
          companyId,
          itemId,
          kind: "COST",
          price: costText(nextDefault),
          changedBy: userId,
        },
      });
    }
    const resolvedCost =
      seesCost(auth) && isGain ? costText(nextDefault ?? defaultCost) : null;

    await tx.stockAdjustment.create({
      data: {
        id,
        companyId,
        number,
        type,
        date: toDate(date),
        reason,
        status: "POSTED",
        createdBy: userId,
      },
    });
    await tx.stockAdjustmentLine.create({
      data: {
        companyId,
        adjustmentId: id,
        itemId,
        quantity: quantityText(target),
        systemQuantity: type === "COUNT" ? quantityText(current) : null,
        unitCost: resolvedCost,
      },
    });
    await postAdjustmentLines(tx, auth, { id, number, type, date });
    await auditChange(tx, auth, meta, {
      action: `${kind}.approve`,
      targetType: kind,
      targetId: id,
      before: { name: number, item: itemName, quantity: quantityText(current) },
      after: { name: number, item: itemName, type, quantity: quantityText(target) },
      reason,
    });
    return {
      item: itemName,
      type,
      quantity: quantityText(target),
      previous: quantityText(current),
    };
  });
  return { ...created, changed: true };
}

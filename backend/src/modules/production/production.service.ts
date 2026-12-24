import type { Prisma } from "../../generated/prisma/client.js";
import { fromDate, toDate, today } from "../../lib/dates.js";
import { AppError } from "../../lib/errors.js";
import { costText, Decimal, moneyText, quantityText, sum } from "../../lib/money.js";
import { pageMeta, toSkipTake } from "../../lib/pagination.js";
import { type Db, prisma } from "../../lib/prisma.js";
import { auditChange, type RequestMeta } from "../../services/audit.service.js";
import { createOnce, documentNotFound, lockDocument } from "../../services/document.service.js";
import { postJournal, reverseSource } from "../../services/ledger.service.js";
import { averageCost, itemStock, moveStock, reverseStock } from "../../services/stock.service.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { stockLines } from "../goods-receipts/goods-receipts.service.js";
import { loadItems } from "../products/item-units.js";
import type {
  Costs,
  ListProductionsQuery,
  NewProductionInput,
  ProductionInput,
} from "./production.schema.js";

const kind = "production";
const seesCost = (auth: AuthContext) => auth.permissions.includes("cost.view");

const listFields = {
  id: true,
  number: true,
  date: true,
  operator: true,
  goodQuantity: true,
  totalCost: true,
  status: true,
  outputItem: { select: { id: true, sku: true, name: true, unit: { select: { name: true } } } },
} satisfies Prisma.ProductionSelect;

type Row = Prisma.ProductionGetPayload<{ select: typeof listFields }>;
const present = (auth: AuthContext, { date, goodQuantity, totalCost, ...row }: Row) => ({
  ...row,
  date: fromDate(date),
  goodQuantity: quantityText(goodQuantity),
  ...(seesCost(auth) && {
    totalCost: moneyText(totalCost),
    unitCost: costText(new Decimal(totalCost).dividedBy(goodQuantity)),
  }),
});

export async function listProductions(auth: AuthContext, query: ListProductionsQuery) {
  const { search, status, from, to, sort, order } = query;
  const contains = { contains: search, mode: "insensitive" } as const;
  const where: Prisma.ProductionWhereInput = {
    companyId: auth.companyId,
    status,
    date: { gte: from && toDate(from), lte: to && toDate(to) },
    OR: search
      ? [
          { number: contains },
          { operator: contains },
          { outputItem: { name: contains } },
          { outputItem: { sku: contains } },
        ]
      : undefined,
  };
  const [rows, total] = await Promise.all([
    prisma.production.findMany({
      where,
      select: listFields,
      orderBy: [{ [sort]: order }, { number: order }],
      ...toSkipTake(query),
    }),
    prisma.production.count({ where }),
  ]);
  return { data: rows.map((row) => present(auth, row)), meta: pageMeta(query, total) };
}

export async function getProduction(auth: AuthContext, id: string) {
  const { companyId } = auth;
  const row = await prisma.production.findFirst({
    where: { companyId, id },
    select: {
      ...listFields,
      plannedQuantity: true,
      damagedQuantity: true,
      laborCost: true,
      overheadCost: true,
      scrapValue: true,
      abnormalLoss: true,
      note: true,
      lines: {
        select: {
          id: true,
          quantity: true,
          wasted: true,
          factor: true,
          value: true,
          unit: { select: { id: true, name: true } },
          item: {
            select: {
              id: true,
              sku: true,
              name: true,
              type: true,
              defaultCost: true,
              unit: { select: { name: true } },
            },
          },
        },
        orderBy: { position: "asc" },
      },
    },
  });
  if (!row) throw documentNotFound();
  const { plannedQuantity, damagedQuantity, note, lines, ...rest } = row;
  const { laborCost, overheadCost, scrapValue, abnormalLoss, ...header } = rest;
  const withCost = seesCost(auth);
  const isOpen = header.status === "DRAFT" || header.status === "PENDING";
  const stock = await itemStock(
    prisma,
    companyId,
    lines.map((line) => line.item.id),
  );

  return {
    ...present(auth, header),
    note,
    plannedQuantity: quantityText(plannedQuantity),
    damagedQuantity: quantityText(damagedQuantity),
    ...(withCost && {
      costs: {
        laborCost: moneyText(laborCost),
        overheadCost: moneyText(overheadCost),
        scrapValue: moneyText(scrapValue),
        abnormalLoss: moneyText(abnormalLoss),
      },
    }),
    lines: lines.map(({ item, quantity, wasted, factor, value, ...line }) => {
      const { defaultCost, ...itemInfo } = item;
      const needed = new Decimal(quantity).times(factor);
      const current = stock.get(item.id);
      const available = current?.available ?? new Decimal(0);
      return {
        ...line,
        item: itemInfo,
        quantity: quantityText(quantity),
        wasted: quantityText(wasted),
        // While it is not posted: is there enough, and what would it cost at today's average?
        ...(isOpen && { available: quantityText(available), isShort: available.lt(needed) }),
        ...(withCost && {
          value: moneyText(isOpen ? needed.times(averageCost(current, defaultCost)) : value),
        }),
      };
    }),
  };
}

function assertMayUse(auth: AuthContext, costs: Costs | undefined) {
  if (costs && !seesCost(auth)) {
    throw new AppError(403, "FORBIDDEN", "Needs permission cost.view");
  }
}

async function check(db: Db, companyId: string, input: ProductionInput) {
  const output = [{ itemId: input.outputItemId }];
  const { items } = await loadItems(db, companyId, output, ["FINISHED_GOOD"]);
  const { factors } = await loadItems(db, companyId, input.lines, ["RAW_MATERIAL", "PACKAGING"]);
  return { output: items.get(input.outputItemId)!.name, factors };
}

const toHeader = ({ lines, costs, date, ...input }: ProductionInput) => ({
  ...input,
  ...costs,
  date: toDate(date),
});

const toLines = (
  companyId: string,
  productionId: string,
  input: ProductionInput,
  factors: Decimal[],
) =>
  input.lines.map((line, position) => ({
    ...line,
    companyId,
    productionId,
    position,
    factor: costText(factors[position]!),
  }));

const summary = (output: string, { date, goodQuantity }: ProductionInput) => ({
  output,
  date,
  quantity: quantityText(goodQuantity),
});

export function createProduction(
  auth: AuthContext,
  { id, ...input }: NewProductionInput,
  meta: RequestMeta,
) {
  assertMayUse(auth, input.costs);
  const { companyId, userId } = auth;
  return createOnce(kind, auth, meta, id, async (tx, number) => {
    const { output, factors } = await check(tx, companyId, input);
    await tx.production.create({
      data: { id, companyId, number, createdBy: userId, ...toHeader(input) },
    });
    await tx.productionLine.createMany({ data: toLines(companyId, id, input, factors) });
    return summary(output, input);
  });
}

export async function updateProduction(
  auth: AuthContext,
  id: string,
  input: ProductionInput,
  meta: RequestMeta,
) {
  assertMayUse(auth, input.costs);
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    const { number } = await lockDocument(tx, kind, companyId, id, "DRAFT");
    const { output, factors } = await check(tx, companyId, input);
    await tx.production.update({
      where: { companyId_id: { companyId, id } },
      data: toHeader(input),
    });
    await tx.productionLine.deleteMany({ where: { companyId, productionId: id } });
    await tx.productionLine.createMany({ data: toLines(companyId, id, input, factors) });
    await auditChange(tx, auth, meta, {
      action: `${kind}.update`,
      targetType: kind,
      targetId: id,
      after: { name: number, ...summary(output, input) },
    });
  });
}

/** The factory enters quantities. Whoever approves adds what it cost. */
export async function setCosts(auth: AuthContext, id: string, meta: RequestMeta, costs: Costs) {
  assertMayUse(auth, costs);
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    const { number } = await lockDocument(tx, kind, companyId, id, "DRAFT", "PENDING");
    await tx.production.update({ where: { companyId_id: { companyId, id } }, data: costs });
    await auditChange(tx, auth, meta, {
      action: `${kind}.costs`,
      targetType: kind,
      targetId: id,
      after: { name: number, ...costs },
    });
  });
}

type Step = "submit" | "send_back" | "cancel";
const steps = {
  submit: { from: ["DRAFT"], to: "PENDING" },
  send_back: { from: ["PENDING"], to: "DRAFT" },
  cancel: { from: ["DRAFT"], to: "CANCELLED" },
} as const;

export async function moveProduction(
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
    await tx.production.update({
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

/**
 * Takes the materials out, brings the good output in and books it, all or nothing.
 * Output = materials + labour + overhead - scrap that can be sold - loss beyond the usual.
 */
export async function approveProduction(auth: AuthContext, id: string, meta: RequestMeta) {
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    const { number } = await lockDocument(tx, kind, companyId, id, "PENDING");
    const production = await tx.production.findUniqueOrThrow({
      where: { companyId_id: { companyId, id } },
      include: { lines: true },
    });
    const { lines, laborCost, overheadCost, scrapValue, abnormalLoss, outputItemId } = production;
    const source = {
      date: fromDate(production.date),
      sourceType: kind,
      sourceId: id,
      sourceNumber: number,
    };

    const values = await moveStock(
      tx,
      auth,
      source,
      lines.map((line) => ({
        itemId: line.itemId,
        kind: "consumption",
        direction: "out",
        quantity: new Decimal(line.quantity).times(line.factor).toDecimalPlaces(4),
      })),
    );
    const applied = new Decimal(laborCost).plus(overheadCost);
    const total = sum(values).plus(applied).minus(scrapValue).minus(abnormalLoss);
    if (total.isNegative()) {
      throw new AppError(409, "COST_BELOW_ZERO", "Scrap and losses are more than the whole cost");
    }
    await moveStock(tx, auth, source, [
      {
        itemId: outputItemId,
        kind: "output",
        direction: "in",
        quantity: production.goodQuantity,
        value: total,
      },
    ]);

    const used = lines.map((line, index) => ({ itemId: line.itemId, value: values[index]! }));
    if (!sum(values).plus(applied).isZero()) {
      await postJournal(tx, auth, {
        ...source,
        event: "post",
        lines: [
          { account: "finishedGoods", debit: total },
          { account: "scrap", debit: scrapValue },
          { account: "stockLosses", debit: abnormalLoss },
          ...(await stockLines(tx, companyId, used)).map(({ account, value }) => ({
            account,
            credit: value,
          })),
          { account: "productionCosts", credit: applied },
        ],
      });
    }
    for (const [index, line] of lines.entries()) {
      await tx.productionLine.update({
        where: { id: line.id, companyId },
        data: { value: moneyText(values[index]!) },
      });
    }
    await tx.production.update({
      where: { companyId_id: { companyId, id } },
      data: { status: "POSTED", totalCost: moneyText(total) },
    });
    await auditChange(tx, auth, meta, {
      action: `${kind}.approve`,
      targetType: kind,
      targetId: id,
      after: { name: number, totalCost: moneyText(total) },
    });
  });
}

/** Only while the whole output is still there at the cost it was made for. */
export async function reverseProduction(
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
    await tx.production.update({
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

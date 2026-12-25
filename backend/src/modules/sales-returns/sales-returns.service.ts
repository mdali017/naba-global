import { type AccountKey, stockAccounts } from "../../config/accounts.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { fromDate, today, toDate } from "../../lib/dates.js";
import { AppError } from "../../lib/errors.js";
import { Decimal, moneyText, quantityText, shareOf, sum } from "../../lib/money.js";
import { pageMeta, toSkipTake } from "../../lib/pagination.js";
import { type Db, prisma } from "../../lib/prisma.js";
import { auditChange, type RequestMeta } from "../../services/audit.service.js";
import { creditLines, reverseCredit, useCredit } from "../../services/dealer-credit.service.js";
import { createOnce, documentNotFound, lockDocument } from "../../services/document.service.js";
import { itemError } from "../../services/item-error.js";
import { type JournalInput, postJournals } from "../../services/ledger.service.js";
import { moveStock, reverseStock, type StockMove } from "../../services/stock.service.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { dealerScope, lockDealer } from "../dealers/dealers.repository.js";
import { returnedQuantities } from "../invoices/invoices.service.js";
import { stockQuantity } from "../orders/orders.service.js";
import type { ListReturnsQuery, NewReturnInput, ReturnInput } from "./sales-returns.schema.js";

const kind = "creditNote";

const listFields = {
  id: true,
  number: true,
  date: true,
  status: true,
  reason: true,
  total: true,
  dealer: { select: { id: true, code: true, name: true } },
  invoice: { select: { id: true, number: true } },
} satisfies Prisma.SalesReturnSelect;

export async function listReturns(auth: AuthContext, query: ListReturnsQuery) {
  const { search, status, dealerId, from, to, sort, order } = query;
  const contains = { contains: search, mode: "insensitive" } as const;
  const where: Prisma.SalesReturnWhereInput = {
    companyId: auth.companyId,
    dealer: dealerScope(auth),
    status,
    dealerId,
    date: { gte: from && toDate(from), lte: to && toDate(to) },
    OR: search
      ? [
          { number: contains },
          { invoice: { number: contains } },
          { dealer: { name: contains } },
        ]
      : undefined,
  };
  const [rows, total] = await Promise.all([
    prisma.salesReturn.findMany({
      where,
      select: listFields,
      orderBy: [{ [sort]: order }, { number: order }],
      ...toSkipTake(query),
    }),
    prisma.salesReturn.count({ where }),
  ]);
  const data = rows.map((row) => ({
    ...row,
    date: fromDate(row.date),
    total: moneyText(row.total),
  }));
  return { data, meta: pageMeta(query, total) };
}

type Line = { invoiceLineId: string; good: Decimal; damaged: Decimal };

/**
 * What the dealer gets back for the lines, and what the goods had cost: the returned share of the
 * invoice line, so several returns together never give back more than was invoiced.
 */
async function valueLines(db: Db, companyId: string, invoiceId: string, lines: Line[]) {
  const rows = await db.invoiceLine.findMany({
    where: { companyId, invoiceId },
    include: { item: { select: { type: true } } },
  });
  const returned = await returnedQuantities(db, companyId, invoiceId);
  const valued = [];
  for (const { invoiceLineId, good, damaged } of lines) {
    const line = rows.find((row) => row.id === invoiceLineId);
    if (!line) throw new AppError(422, "VALIDATION_FAILED", "Not a line of this invoice");
    const before = returned(invoiceLineId);
    const quantity = good.plus(damaged);
    const remaining = new Decimal(line.quantity).minus(before);
    if (quantity.gt(remaining)) {
      throw await itemError(db, companyId, line.itemId, "EXCEEDS_INVOICED", "More than was sold", {
        remaining: quantityText(remaining),
      });
    }
    const share = (amount: Prisma.Decimal, part = quantity, start = before) =>
      shareOf(amount, line.quantity, part, start);
    const cost = share(line.costAmount);
    const goodCost = share(line.costAmount, good);
    valued.push({
      line,
      good,
      damaged,
      before,
      net: share(line.netAmount),
      tax: share(line.taxAmount),
      cost,
      goodCost,
      damagedCost: cost.minus(goodCost),
    });
  }
  return valued;
}

type Valued = Awaited<ReturnType<typeof valueLines>>;
const totalsOf = (lines: Valued) => {
  const [net, tax] = [sum(lines.map((line) => line.net)), sum(lines.map((line) => line.tax))];
  return { net, tax, total: net.plus(tax), cost: sum(lines.map((line) => line.cost)) };
};

export async function getReturn(auth: AuthContext, id: string) {
  const { companyId } = auth;
  const row = await prisma.salesReturn.findFirst({
    where: { companyId, id, dealer: dealerScope(auth) },
    select: {
      ...listFields,
      netAmount: true,
      taxAmount: true,
      lines: {
        select: {
          id: true,
          invoiceLineId: true,
          good: true,
          damaged: true,
          item: { select: { id: true, sku: true, name: true } },
          invoiceLine: { select: { quantity: true, unitName: true, position: true } },
        },
        orderBy: { invoiceLine: { position: "asc" } },
      },
    },
  });
  if (!row) throw documentNotFound();
  const { lines, ...entry } = row;
  // Until it is approved, the amounts are what it would be worth now.
  const isWaiting = row.status === "DRAFT" || row.status === "PENDING";
  const estimate = isWaiting
    ? await valueLines(prisma, companyId, row.invoice.id, lines.map(toLine)).then(totalsOf, () => null)
    : null;
  const used = await prisma.dealerAllocation.findMany({
    where: { companyId, source: "CREDIT_NOTE", sourceId: id, voidedAt: null },
    select: { target: true, targetId: true, amount: true },
  });
  return {
    ...entry,
    date: fromDate(entry.date),
    netAmount: moneyText(estimate?.net ?? entry.netAmount),
    taxAmount: moneyText(estimate?.tax ?? entry.taxAmount),
    total: moneyText(estimate?.total ?? entry.total),
    /** The part that is not needed for an invoice, and stays as an advance. */
    advance: moneyText(
      row.status === "POSTED"
        ? new Decimal(entry.total).minus(sum(used.map((part) => part.amount)))
        : 0,
    ),
    lines: lines.map(({ invoiceLine, good, damaged, ...line }) => ({
      ...line,
      unitName: invoiceLine.unitName,
      sold: quantityText(invoiceLine.quantity),
      good: quantityText(good),
      damaged: quantityText(damaged),
    })),
  };
}

const toLine = (line: {
  invoiceLineId: string;
  good: string | Prisma.Decimal;
  damaged: string | Prisma.Decimal;
}): Line => ({
  invoiceLineId: line.invoiceLineId,
  good: new Decimal(line.good),
  damaged: new Decimal(line.damaged),
});

async function check(db: Db, auth: AuthContext, input: ReturnInput) {
  const { companyId } = auth;
  const invoice = await db.invoice.findFirst({
    where: { companyId, id: input.invoiceId, dealer: dealerScope(auth) },
    select: { number: true, dealerId: true, dealerName: true, date: true },
  });
  if (!invoice) throw new AppError(422, "VALIDATION_FAILED", "Unknown invoice");
  if (input.date < fromDate(invoice.date)) {
    throw new AppError(422, "VALIDATION_FAILED", "Before the day of the invoice");
  }
  const valued = await valueLines(db, companyId, input.invoiceId, input.lines.map(toLine));
  return {
    dealerId: invoice.dealerId,
    lines: valued.map(({ line, good, damaged }) => ({
      invoiceLineId: line.id,
      itemId: line.itemId,
      good: quantityText(good),
      damaged: quantityText(damaged),
    })),
    summary: {
      dealer: invoice.dealerName,
      invoice: invoice.number,
      date: input.date,
      total: moneyText(totalsOf(valued).total),
      reason: input.reason,
    },
  };
}

export function createReturn(
  auth: AuthContext,
  { id, ...input }: NewReturnInput,
  meta: RequestMeta,
) {
  const { companyId, userId } = auth;
  const { invoiceId, reason } = input;
  return createOnce(kind, auth, meta, id, async (tx, number) => {
    const { dealerId, lines, summary } = await check(tx, auth, input);
    await tx.salesReturn.create({
      data: {
        id,
        companyId,
        number,
        invoiceId,
        dealerId,
        date: toDate(input.date),
        reason,
        createdBy: userId,
      },
    });
    await tx.salesReturnLine.createMany({
      data: lines.map((line) => ({ ...line, companyId, returnId: id })),
    });
    return summary;
  });
}

/** Locks the dealer first, because the credit note changes what they owe. */
async function lockReturn(db: Db, auth: AuthContext, id: string, ...allowed: string[]) {
  const { companyId } = auth;
  const row = await db.salesReturn.findFirst({
    where: { companyId, id, dealer: dealerScope(auth) },
    select: { dealerId: true, invoiceId: true },
  });
  if (!row) throw documentNotFound();
  await lockDealer(db, companyId, row.dealerId);
  return { ...row, ...(await lockDocument(db, kind, companyId, id, ...allowed)) };
}

export async function updateReturn(
  auth: AuthContext,
  id: string,
  input: ReturnInput,
  meta: RequestMeta,
) {
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    const { number, invoiceId } = await lockReturn(tx, auth, id, "DRAFT");
    if (invoiceId !== input.invoiceId) {
      throw new AppError(422, "VALIDATION_FAILED", "A return stays with its invoice");
    }
    const { lines, summary } = await check(tx, auth, input);
    await tx.salesReturn.update({
      where: { companyId_id: { companyId, id } },
      data: { date: toDate(input.date), reason: input.reason },
    });
    await tx.salesReturnLine.deleteMany({ where: { companyId, returnId: id } });
    await tx.salesReturnLine.createMany({
      data: lines.map((line) => ({ ...line, companyId, returnId: id })),
    });
    await auditChange(tx, auth, meta, {
      action: `${kind}.update`,
      targetType: kind,
      targetId: id,
      after: { name: number, ...summary },
    });
  });
}

type Step = "submit" | "send_back" | "cancel";
const steps = {
  submit: { from: ["DRAFT"], to: "PENDING" },
  send_back: { from: ["PENDING"], to: "DRAFT" },
  cancel: { from: ["DRAFT", "PENDING"], to: "CANCELLED" },
} as const;

export async function moveReturn(
  auth: AuthContext,
  id: string,
  step: Step,
  reason: string | undefined,
  meta: RequestMeta,
) {
  const { companyId } = auth;
  const { from, to } = steps[step];
  await prisma.$transaction(async (tx) => {
    const { number, status } = await lockReturn(tx, auth, id, ...from);
    await tx.salesReturn.update({
      where: { companyId_id: { companyId, id } },
      data: { status: to },
    });
    await auditChange(tx, auth, meta, {
      action: `${kind}.${step}`,
      targetType: kind,
      targetId: id,
      before: { name: number, status },
      after: { name: number, status: to },
      reason,
    });
  });
}

/**
 * Makes it a credit note. Sales, VAT and cost are taken back, good goods can be sold again, and
 * damaged goods are a loss. The credit settles its own invoice first; the rest is an advance.
 */
export async function approveReturn(auth: AuthContext, id: string, meta: RequestMeta) {
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    const { number, dealerId, invoiceId } = await lockReturn(tx, auth, id, "PENDING");
    const entry = await tx.salesReturn.findUniqueOrThrow({
      where: { companyId_id: { companyId, id } },
      include: { lines: true },
    });
    const date = fromDate(entry.date);
    const lines = await valueLines(tx, companyId, invoiceId, entry.lines.map(toLine));
    const { net, tax, total, cost } = totalsOf(lines);

    const good = lines.filter((entry) => entry.good.gt(0));
    const moves = good.map(({ line, good: quantity, before, goodCost }): StockMove => ({
      itemId: line.itemId,
      kind: "sales_return",
      direction: "in",
      quantity: stockQuantity(line.factor, quantity, before),
      value: goodCost,
    }));
    await moveStock(tx, auth, { date, sourceType: kind, sourceId: id, sourceNumber: number }, moves);

    const used = await useCredit(tx, auth, {
      source: "CREDIT_NOTE",
      sourceId: id,
      dealerId,
      available: total,
      date,
      first: invoiceId,
    });
    const source = { date, sourceType: kind, sourceId: id, sourceNumber: number };
    const journals: JournalInput[] = [];
    if (!total.isZero()) {
      journals.push({
        ...source,
        event: "post",
        description: entry.reason,
        lines: [
          { account: "salesReturns", debit: net },
          { account: "outputTax", debit: tax },
          ...creditLines(dealerId, total, used),
        ],
      });
    }
    if (!cost.isZero()) {
      const stockBy = new Map<AccountKey, Decimal>();
      for (const { line, goodCost } of good) {
        const account = stockAccounts[line.item.type as keyof typeof stockAccounts];
        stockBy.set(account, (stockBy.get(account) ?? new Decimal(0)).plus(goodCost));
      }
      journals.push({
        ...source,
        event: "cost",
        lines: [
          ...[...stockBy].map(([account, debit]) => ({ account, debit })),
          { account: "stockLosses", debit: sum(lines.map((line) => line.damagedCost)) },
          { account: "costOfSales", credit: cost },
        ],
      });
    }
    await postJournals(tx, auth, journals);
    // Kept per line, so reports can take a return off the sales of its item.
    for (const [index, line] of lines.entries()) {
      await tx.salesReturnLine.update({
        where: { id: entry.lines[index]!.id, companyId },
        data: {
          netAmount: moneyText(line.net),
          taxAmount: moneyText(line.tax),
          costAmount: moneyText(line.cost),
        },
      });
    }
    await tx.salesReturn.update({
      where: { companyId_id: { companyId, id } },
      data: {
        status: "POSTED",
        netAmount: moneyText(net),
        taxAmount: moneyText(tax),
        total: moneyText(total),
        costAmount: moneyText(cost),
      },
    });
    await auditChange(tx, auth, meta, {
      action: `${kind}.approve`,
      targetType: kind,
      targetId: id,
      after: { name: number, total: moneyText(total), advance: moneyText(total.minus(used)) },
    });
  });
}

export async function reverseReturn(
  auth: AuthContext,
  id: string,
  reason: string,
  meta: RequestMeta,
) {
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    const { number } = await lockReturn(tx, auth, id, "POSTED");
    const date = today();
    await reverseCredit(tx, auth, { source: "CREDIT_NOTE", sourceId: id }, { date, reason });
    await reverseStock(tx, auth, { date, sourceType: kind, sourceId: id, sourceNumber: number });
    await tx.salesReturn.update({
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

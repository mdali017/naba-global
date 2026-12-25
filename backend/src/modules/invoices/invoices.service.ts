import type { Prisma } from "../../generated/prisma/client.js";
import { fromDate, today, toDate } from "../../lib/dates.js";
import { AppError } from "../../lib/errors.js";
import { costText, Decimal, moneyText, quantityText, sum } from "../../lib/money.js";
import { pageMeta, toSkipTake } from "../../lib/pagination.js";
import { type Db, prisma } from "../../lib/prisma.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { dealerScope } from "../dealers/dealers.repository.js";
import type { ListInvoicesQuery } from "./invoices.schema.js";

const listFields = {
  id: true,
  number: true,
  date: true,
  dueDate: true,
  total: true,
  dealer: { select: { id: true, code: true, name: true } },
  order: { select: { id: true, number: true } },
  delivery: { select: { id: true, number: true } },
} satisfies Prisma.InvoiceSelect;

/** What is still to be paid of each invoice, by its id. */
export async function openAmounts(db: Db, companyId: string, ids: string[]) {
  if (ids.length === 0) return new Map<string, Decimal>();
  const rows = await db.$queryRaw<{ id: string; open: string }[]>`
    SELECT target_id::text AS id, open::text FROM erp.dealer_debts
    WHERE company_id = ${companyId}::uuid AND target = 'INVOICE' AND target_id = ANY(${ids}::uuid[])`;
  return new Map(rows.map((row) => [row.id, new Decimal(row.open)]));
}

export type InvoiceState = "open" | "overdue" | "paid";
const stateOf = (open: Decimal, dueDate: string): InvoiceState =>
  open.lte(0) ? "paid" : dueDate < today() ? "overdue" : "open";

/**
 * Finds invoices by what is open, which the database knows and not the invoice itself. Only the
 * unpaid ones are listed: they stay few, while the paid ones become more every year.
 */
async function whereState(companyId: string, state: InvoiceState) {
  const rows = await prisma.$queryRaw<{ id: string; isLate: boolean }[]>`
    SELECT target_id::text AS id, due_date < ${today()}::date AS "isLate"
    FROM erp.dealer_debts
    WHERE company_id = ${companyId}::uuid AND target = 'INVOICE' AND open > 0`;
  const ids = rows.filter((row) => state !== "overdue" || row.isLate).map((row) => row.id);
  return state === "paid" ? { notIn: ids } : { in: ids };
}

export async function listInvoices(
  auth: AuthContext,
  query: ListInvoicesQuery,
  page: { skip: number; take: number } = toSkipTake(query),
) {
  const { companyId } = auth;
  const { search, state, dealerId, from, to, sort, order } = query;
  const contains = { contains: search, mode: "insensitive" } as const;
  const where: Prisma.InvoiceWhereInput = {
    companyId,
    dealer: dealerScope(auth),
    dealerId,
    id: state && (await whereState(companyId, state)),
    date: { gte: from && toDate(from), lte: to && toDate(to) },
    OR: search
      ? [
          { number: contains },
          { dealerName: contains },
          { order: { number: contains } },
          { delivery: { number: contains } },
        ]
      : undefined,
  };
  const [rows, total] = await Promise.all([
    prisma.invoice.findMany({
      where,
      select: listFields,
      orderBy: [{ [sort]: order }, { number: order }],
      ...page,
    }),
    prisma.invoice.count({ where }),
  ]);
  const open = await openAmounts(
    prisma,
    companyId,
    rows.map((row) => row.id),
  );
  const data = rows.map((row) => {
    const left = open.get(row.id) ?? new Decimal(0);
    const dueDate = fromDate(row.dueDate);
    return {
      ...row,
      date: fromDate(row.date),
      dueDate,
      total: moneyText(row.total),
      open: moneyText(left),
      state: stateOf(left, dueDate),
    };
  });
  return { data, meta: pageMeta(query, total) };
}

/** Sent back so far per invoice line, reversed returns left out. */
export async function returnedQuantities(db: Db, companyId: string, invoiceId: string) {
  const rows = await db.salesReturnLine.groupBy({
    by: ["invoiceLineId"],
    where: { companyId, return: { invoiceId, status: "POSTED" } },
    _sum: { good: true, damaged: true },
  });
  const returned = new Map(
    rows.map((row) => [
      row.invoiceLineId,
      new Decimal(row._sum.good ?? 0).plus(row._sum.damaged ?? 0),
    ]),
  );
  return (lineId: string) => returned.get(lineId) ?? new Decimal(0);
}

/** What settled an invoice, with the number of the payment or credit note. */
async function settlements(companyId: string, invoiceId: string) {
  const rows = await prisma.dealerAllocation.findMany({
    where: { companyId, target: "INVOICE", targetId: invoiceId, voidedAt: null },
    select: { id: true, source: true, sourceId: true, amount: true, date: true },
    // What was settled at the same moment stays in the order in which it was settled.
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  const idsOf = (source: string) => ({
    companyId,
    id: { in: rows.filter((row) => row.source === source).map((row) => row.sourceId) },
  });
  const select = { id: true, number: true } as const;
  const found = [
    ...(await prisma.dealerPayment.findMany({ where: idsOf("PAYMENT"), select })),
    ...(await prisma.salesReturn.findMany({ where: idsOf("CREDIT_NOTE"), select })),
    ...(await prisma.commission.findMany({ where: idsOf("COMMISSION"), select })),
  ];
  const numbers = new Map(found.map((row) => [row.id, row.number]));
  return rows.map((row) => ({
    ...row,
    number: numbers.get(row.sourceId) ?? null,
    amount: moneyText(row.amount),
    date: fromDate(row.date),
  }));
}

export const invoiceNotFound = () => new AppError(404, "NOT_FOUND", "Invoice not found");

export async function getInvoice(auth: AuthContext, id: string) {
  const { companyId } = auth;
  const row = await prisma.invoice.findFirst({
    where: { companyId, id, dealer: dealerScope(auth) },
    select: {
      ...listFields,
      dealerName: true,
      dealerAddress: true,
      dealerBin: true,
      deliveryAddress: true,
      pricesIncludeVat: true,
      grossAmount: true,
      discountAmount: true,
      netAmount: true,
      taxAmount: true,
      transportCharge: true,
      costAmount: true,
      createdAt: true,
      delivery: { select: { id: true, number: true, driver: true, vehicle: true } },
      lines: {
        omit: { companyId: true, invoiceId: true, position: true },
        orderBy: { position: "asc" },
      },
      returns: {
        where: { status: { not: "CANCELLED" } },
        select: { id: true, number: true, date: true, status: true, total: true },
        orderBy: { number: "asc" },
      },
    },
  });
  if (!row) throw invoiceNotFound();
  const { costAmount, lines, returns, ...invoice } = row;
  const seesCost = auth.permissions.includes("cost.view");
  const seesReturns = auth.permissions.includes("returns.view");
  const open = (await openAmounts(prisma, companyId, [id])).get(id) ?? new Decimal(0);
  const returned = await returnedQuantities(prisma, companyId, id);
  const settled = await settlements(companyId, id);
  const dueDate = fromDate(invoice.dueDate);
  const creditNotes = sum(
    settled.filter((entry) => entry.source === "CREDIT_NOTE").map((entry) => entry.amount),
  );
  return {
    ...invoice,
    date: fromDate(invoice.date),
    dueDate,
    grossAmount: moneyText(invoice.grossAmount),
    discountAmount: moneyText(invoice.discountAmount),
    netAmount: moneyText(invoice.netAmount),
    taxAmount: moneyText(invoice.taxAmount),
    transportCharge: moneyText(invoice.transportCharge),
    total: moneyText(invoice.total),
    credited: moneyText(creditNotes),
    paid: moneyText(new Decimal(invoice.total).minus(open).minus(creditNotes)),
    open: moneyText(open),
    state: stateOf(open, dueDate),
    settlements: settled,
    returns: seesReturns
      ? returns.map((entry) => ({
          ...entry,
          date: fromDate(entry.date),
          total: moneyText(entry.total),
        }))
      : [],
    ...(seesCost && { costAmount: moneyText(costAmount) }),
    lines: lines.map(({ costAmount: cost, ...line }) => {
      const back = returned(line.id);
      return {
        ...line,
        factor: costText(line.factor),
        quantity: quantityText(line.quantity),
        returned: quantityText(back),
        returnable: quantityText(new Decimal(line.quantity).minus(back)),
        unitPrice: moneyText(line.unitPrice),
        grossAmount: moneyText(line.grossAmount),
        discountAmount: moneyText(line.discountAmount),
        netAmount: moneyText(line.netAmount),
        taxRate: moneyText(line.taxRate),
        taxAmount: moneyText(line.taxAmount),
        ...(seesCost && { costAmount: moneyText(cost) }),
      };
    }),
  };
}

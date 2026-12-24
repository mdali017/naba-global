import { randomUUID } from "node:crypto";
import { type AccountKey, stockAccounts } from "../../config/accounts.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { addDays, today, toDate } from "../../lib/dates.js";
import { Decimal, moneyText, quantityText, shareOf, sum } from "../../lib/money.js";
import type { Db } from "../../lib/prisma.js";
import { applyAdvances } from "../../services/dealer-credit.service.js";
import { type Actor, type JournalInput, postJournals } from "../../services/ledger.service.js";
import { takeNumber } from "../../services/sequence.service.js";
import { splitTax } from "../pricing/pricing.math.js";

type Part = {
  line: Prisma.SalesOrderLineModel;
  /** Delivered now and before, in the unit of the order. */
  quantity: Decimal;
  before: Decimal;
  cost: Decimal;
};

type NewInvoice = {
  deliveryId: string;
  orderId: string;
  dealerId: string;
  date: string;
  parts: Part[];
};

/** The part of the transport charge that goes with these goods, by their value. */
async function transportShare(
  db: Db,
  companyId: string,
  order: { id: string; transportCharge: Prisma.Decimal; grossAmount: Prisma.Decimal },
  gross: Decimal,
) {
  const { _sum, _count } = await db.invoice.aggregate({
    where: { companyId, orderId: order.id },
    _sum: { grossAmount: true },
    _count: true,
  });
  // Goods that cost nothing: the first delivery brings the charge.
  if (new Decimal(order.grossAmount).isZero()) {
    return _count === 0 ? new Decimal(order.transportCharge) : new Decimal(0);
  }
  return shareOf(order.transportCharge, order.grossAmount, gross, _sum.grossAmount ?? 0);
}

/** Leaves out journals about nothing, such as goods that are given away and cost nothing. */
const hasAmounts = ({ lines }: JournalInput) =>
  lines.some((line) => !new Decimal(line.debit ?? 0).equals(line.credit ?? 0));

/**
 * The invoice of a delivery. Every amount is the delivered share of what the order says, so the
 * invoices of an order add up to it exactly. Money the dealer already paid settles it at once.
 */
export async function createInvoice(
  db: Db,
  actor: Actor,
  { deliveryId, orderId, dealerId, date, parts }: NewInvoice,
) {
  const { companyId, userId } = actor;
  const order = await db.salesOrder.findUniqueOrThrow({
    where: { companyId_id: { companyId, id: orderId } },
    include: { dealer: true },
  });
  const items = new Map(
    (
      await db.item.findMany({
        where: { companyId, id: { in: parts.map((part) => part.line.itemId) } },
        select: { id: true, sku: true, name: true, type: true },
      })
    ).map((item) => [item.id, item]),
  );
  const units = new Map(
    (
      await db.masterValue.findMany({
        where: { companyId, id: { in: parts.map((part) => part.line.unitId) } },
        select: { id: true, name: true },
      })
    ).map((unit) => [unit.id, unit.name]),
  );

  const lines = parts.map(({ line, quantity, before, cost }, position) => {
    const share = (amount: Prisma.Decimal) => shareOf(amount, line.quantity, quantity, before);
    const item = items.get(line.itemId)!;
    const [discount, net, tax] = [line.discountAmount, line.netAmount, line.taxAmount].map(share);
    return {
      id: randomUUID(),
      companyId,
      position,
      itemId: item.id,
      sku: item.sku,
      name: item.name,
      unitName: units.get(line.unitId)!,
      factor: line.factor,
      quantity: quantityText(quantity),
      unitPrice: line.unitPrice,
      // Added up from its parts, so an invoice always adds up as well.
      grossAmount: sum([net!, discount!, order.pricesIncludeVat ? tax! : 0]),
      discountAmount: discount!,
      netAmount: net!,
      taxCode: line.taxCode,
      taxRate: line.taxRate,
      taxAmount: tax!,
      costAmount: cost,
    };
  });
  const total = (key: "grossAmount" | "discountAmount" | "netAmount" | "taxAmount" | "costAmount") =>
    sum(lines.map((line) => line[key]));
  const [net, tax, cost] = [total("netAmount"), total("taxAmount"), total("costAmount")];
  const transport = await transportShare(db, companyId, order, total("grossAmount"));
  const invoiceTotal = net.plus(tax).plus(transport);

  const id = randomUUID();
  const number = await takeNumber(db, companyId, "invoice");
  const { dealer } = order;
  await db.invoice.create({
    data: {
      id,
      companyId,
      number,
      deliveryId,
      orderId,
      dealerId,
      salesExecutiveId: order.salesExecutiveId,
      date: toDate(date),
      dueDate: toDate(addDays(date, order.paymentDays)),
      dealerName: dealer.name,
      dealerAddress: dealer.billingAddress,
      dealerBin: dealer.bin,
      deliveryAddress: order.deliveryAddress,
      pricesIncludeVat: order.pricesIncludeVat,
      grossAmount: moneyText(total("grossAmount")),
      discountAmount: moneyText(total("discountAmount")),
      netAmount: moneyText(net),
      taxAmount: moneyText(tax),
      transportCharge: moneyText(transport),
      total: moneyText(invoiceTotal),
      costAmount: moneyText(cost),
      createdBy: userId,
    },
  });
  await db.invoiceLine.createMany({
    data: lines.map((line) => ({
      ...line,
      invoiceId: id,
      grossAmount: moneyText(line.grossAmount),
      discountAmount: moneyText(line.discountAmount),
      netAmount: moneyText(line.netAmount),
      taxAmount: moneyText(line.taxAmount),
      costAmount: moneyText(line.costAmount),
    })),
  });

  // Sales and discounts are booked without VAT, also when the prices include it.
  const discount = sum(
    lines.map((line) => {
      const before = splitTax(line.grossAmount, line.taxRate, order.pricesIncludeVat).net;
      return Decimal.max(before.minus(line.netAmount), 0);
    }),
  );
  const costBy = new Map<AccountKey, Decimal>();
  for (const line of lines) {
    const account = stockAccounts[items.get(line.itemId)!.type as keyof typeof stockAccounts];
    costBy.set(account, (costBy.get(account) ?? new Decimal(0)).plus(line.costAmount));
  }
  const source = { date, sourceType: "invoice", sourceId: id, sourceNumber: number };
  const journals: JournalInput[] = [
    {
      ...source,
      event: "post",
      lines: [
        { account: "receivables", debit: invoiceTotal, dealerId },
        { account: "salesDiscounts", debit: discount },
        { account: "sales", credit: net.plus(discount) },
        { account: "outputTax", credit: tax },
        { account: "transportIncome", credit: transport },
      ],
    },
    {
      ...source,
      event: "cost",
      lines: [
        { account: "costOfSales", debit: cost },
        ...[...costBy].map(([account, credit]) => ({ account, credit })),
      ],
    },
  ];
  await postJournals(db, actor, journals.filter(hasAmounts));
  await applyAdvances(db, actor, dealerId, today());
  return { id, number, total: moneyText(invoiceTotal) };
}

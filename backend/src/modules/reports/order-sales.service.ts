import { fromDate, toDate } from "../../lib/dates.js";
import { Decimal, moneyText, quantityText, sum } from "../../lib/money.js";
import { prisma } from "../../lib/prisma.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { dealerScope } from "../dealers/dealers.repository.js";
import { computeOrderDisplayStates } from "../orders/orders.service.js";
import type { ReportRow } from "./report.types.js";
import type { ReportQuery } from "./reports.schema.js";

export type EnrichedOrder = {
  id: string;
  number: string;
  date: string;
  dealerId: string;
  dealerCode: string;
  dealerName: string;
  displayStatus: "PROCESSING" | "COMPLETE" | "CANCELLED";
  invoiced: boolean;
  gross: Decimal;
  discount: Decimal;
  net: Decimal;
  tax: Decimal;
  transport: Decimal;
  total: Decimal;
  paid: Decimal;
  due: Decimal;
  lines: {
    itemId: string;
    sku: string;
    item: string;
    unit: string;
    quantity: Decimal;
    discount: Decimal;
    net: Decimal;
    tax: Decimal;
    total: Decimal;
    /** Locked weighted-average unit cost when the order was saved (null on legacy rows). */
    unitCost: Decimal | null;
    /** Locked weighted-average line cost when the order was saved (null on legacy rows). */
    costAmount: Decimal | null;
  }[];
  /** Actual posted invoice COGS & delivered stock qty per item (for delivered orders). */
  invoicedByItem: Map<string, { qty: Decimal; cost: Decimal }>;
};

const formatItemName = (item: {
  name: string;
  size: { name: string } | null;
  shade: { name: string } | null;
}) => [item.name, item.size?.name, item.shade?.name].filter(Boolean).join(" · ");

/**
 * Loads all orders matching the report filters and computes their live 3-state status,
 * deduplicated paid amount, and remaining due using the exact same logic as /orders.
 */
export async function loadEnrichedOrders(
  auth: AuthContext,
  query: Pick<
    ReportQuery,
    "from" | "to" | "dealerId" | "salesExecutiveId" | "territoryId" | "itemId" | "orderStatus"
  >,
): Promise<EnrichedOrder[]> {
  const { companyId } = auth;
  const rows = await prisma.salesOrder.findMany({
    where: {
      companyId,
      dealer: {
        AND: [dealerScope(auth), query.territoryId ? { territoryId: query.territoryId } : {}],
      },
      dealerId: query.dealerId,
      salesExecutiveId: query.salesExecutiveId,
      date: { gte: toDate(query.from), lte: toDate(query.to) },
      ...(query.itemId ? { lines: { some: { itemId: query.itemId } } } : {}),
    },
    select: {
      id: true,
      number: true,
      date: true,
      dealerId: true,
      status: true,
      grossAmount: true,
      discountAmount: true,
      netAmount: true,
      taxAmount: true,
      transportCharge: true,
      total: true,
      dealer: { select: { code: true, name: true } },
      _count: { select: { invoices: true } },
      invoices: {
        select: {
          lines: {
            select: { itemId: true, quantity: true, factor: true, costAmount: true },
          },
        },
      },
      lines: {
        select: {
          itemId: true,
          quantity: true,
          factor: true,
          discountAmount: true,
          netAmount: true,
          taxAmount: true,
          unitCost: true,
          costAmount: true,
          item: {
            select: {
              sku: true,
              name: true,
              size: { select: { name: true } },
              shade: { select: { name: true } },
              unit: { select: { name: true } },
            },
          },
        },
        orderBy: { position: "asc" },
      },
    },
    orderBy: [{ date: "desc" }, { number: "desc" }],
  });

  const states = await computeOrderDisplayStates(
    prisma,
    companyId,
    rows.map(({ dealer: _d, _count: _c, invoices: _i, lines: _l, ...order }) => order),
  );

  return rows.map((row) => {
    const state = states.get(row.id)!;
    const invoicedByItem = new Map<string, { qty: Decimal; cost: Decimal }>();
    for (const invoice of row.invoices) {
      for (const invLine of invoice.lines) {
        const entry = invoicedByItem.get(invLine.itemId) ?? {
          qty: new Decimal(0),
          cost: new Decimal(0),
        };
        entry.qty = entry.qty.plus(new Decimal(invLine.quantity).times(invLine.factor));
        entry.cost = entry.cost.plus(invLine.costAmount);
        invoicedByItem.set(invLine.itemId, entry);
      }
    }
    return {
      id: row.id,
      number: row.number,
      date: fromDate(row.date),
      dealerId: row.dealerId,
      dealerCode: row.dealer.code,
      dealerName: row.dealer.name,
      displayStatus: state.displayStatus,
      invoiced: row._count.invoices > 0,
      gross: new Decimal(row.grossAmount),
      discount: new Decimal(row.discountAmount),
      net: new Decimal(row.netAmount),
      tax: new Decimal(row.taxAmount),
      transport: new Decimal(row.transportCharge),
      total: new Decimal(row.total),
      paid: state.paidAmount,
      due: state.dueAmount,
      invoicedByItem,
      lines: row.lines.map((line) => {
        const net = new Decimal(line.netAmount);
        const tax = new Decimal(line.taxAmount);
        return {
          itemId: line.itemId,
          sku: line.item.sku,
          item: formatItemName(line.item),
          unit: line.item.unit.name,
          quantity: new Decimal(line.quantity).times(line.factor).toDecimalPlaces(4),
          discount: new Decimal(line.discountAmount),
          net,
          tax,
          total: net.plus(tax),
          unitCost: line.unitCost !== null ? new Decimal(line.unitCost) : null,
          costAmount: line.costAmount !== null ? new Decimal(line.costAmount) : null,
        };
      }),
    };
  });
}

const bucket = () => ({
  count: 0,
  gross: new Decimal(0),
  discount: new Decimal(0),
  net: new Decimal(0),
  tax: new Decimal(0),
  transport: new Decimal(0),
  total: new Decimal(0),
  paid: new Decimal(0),
  due: new Decimal(0),
});

function addOrder(target: ReturnType<typeof bucket>, order: EnrichedOrder) {
  target.count += 1;
  target.gross = target.gross.plus(order.gross);
  target.discount = target.discount.plus(order.discount);
  target.net = target.net.plus(order.net);
  target.tax = target.tax.plus(order.tax);
  target.transport = target.transport.plus(order.transport);
  target.total = target.total.plus(order.total);
  target.paid = target.paid.plus(order.paid);
  target.due = target.due.plus(order.due);
}

const formatBucket = (b: ReturnType<typeof bucket>) => ({
  count: b.count,
  gross: moneyText(b.gross),
  discount: moneyText(b.discount),
  net: moneyText(b.net),
  tax: moneyText(b.tax),
  transport: moneyText(b.transport),
  total: moneyText(b.total),
  paid: moneyText(b.paid),
  due: moneyText(b.due),
});

export function summarizeEnrichedOrders(orders: EnrichedOrder[]) {
  const processing = bucket();
  const complete = bucket();
  const cancelled = bucket();
  const active = bucket();
  let invoicedCount = 0;
  let uninvoicedCount = 0;
  let uninvoicedValue = new Decimal(0);

  for (const order of orders) {
    if (order.displayStatus === "CANCELLED") {
      addOrder(cancelled, order);
      continue;
    }
    addOrder(active, order);
    if (order.displayStatus === "COMPLETE") addOrder(complete, order);
    else addOrder(processing, order);

    if (order.invoiced) invoicedCount += 1;
    else {
      uninvoicedCount += 1;
      uninvoicedValue = uninvoicedValue.plus(order.total);
    }
  }

  return {
    totalCount: orders.length,
    totalValue: moneyText(sum(orders.map((o) => o.total))),
    active: formatBucket(active),
    processing: formatBucket(processing),
    complete: formatBucket(complete),
    cancelled: formatBucket(cancelled),
    invoicedCount,
    uninvoicedCount,
    uninvoicedValue: moneyText(uninvoicedValue),
  };
}

/**
 * Filter orders for the table/exports:
 * - When `orderStatus` is explicitly chosen, return only matching orders.
 * - By default, return all active sales orders (Processing + Complete) so totals never include Cancelled.
 */
export function selectOrdersForReport(
  orders: EnrichedOrder[],
  orderStatus: ReportQuery["orderStatus"],
) {
  return orderStatus
    ? orders.filter((order) => order.displayStatus === orderStatus)
    : orders.filter((order) => order.displayStatus !== "CANCELLED");
}

export function groupOrdersByKey(
  orders: EnrichedOrder[],
  keyOf: (order: EnrichedOrder) => { id: string; values: Record<string, string | null> },
  linkFor?: (id: string) => { type: string; id: string } | undefined,
): ReportRow[] {
  type Group = {
    id: string;
    values: Record<string, string | null>;
    count: number;
    processing: Decimal;
    complete: Decimal;
    net: Decimal;
    tax: Decimal;
    transport: Decimal;
    total: Decimal;
    paid: Decimal;
    due: Decimal;
  };
  const map = new Map<string, Group>();
  for (const order of orders) {
    const { id, values } = keyOf(order);
    const group = map.get(id) ?? {
      id,
      values,
      count: 0,
      processing: new Decimal(0),
      complete: new Decimal(0),
      net: new Decimal(0),
      tax: new Decimal(0),
      transport: new Decimal(0),
      total: new Decimal(0),
      paid: new Decimal(0),
      due: new Decimal(0),
    };
    group.count += 1;
    if (order.displayStatus === "PROCESSING") group.processing = group.processing.plus(order.total);
    if (order.displayStatus === "COMPLETE") group.complete = group.complete.plus(order.total);
    group.net = group.net.plus(order.net);
    group.tax = group.tax.plus(order.tax);
    group.transport = group.transport.plus(order.transport);
    group.total = group.total.plus(order.total);
    group.paid = group.paid.plus(order.paid);
    group.due = group.due.plus(order.due);
    map.set(id, group);
  }
  return [...map.values()].map((group) => ({
    values: {
      ...group.values,
      orders: String(group.count),
      processing: moneyText(group.processing),
      complete: moneyText(group.complete),
      net: moneyText(group.net),
      tax: moneyText(group.tax),
      transport: moneyText(group.transport),
      total: moneyText(group.total),
      paid: moneyText(group.paid),
      due: moneyText(group.due),
    },
    ...(linkFor && linkFor(group.id) ? { link: linkFor(group.id) } : {}),
  }));
}

export function groupOrdersByItem(orders: EnrichedOrder[], itemId?: string) {
  type Group = {
    itemId: string;
    sku: string;
    item: string;
    unit: string;
    orderIds: Set<string>;
    quantity: Decimal;
    discount: Decimal;
    net: Decimal;
    tax: Decimal;
    total: Decimal;
  };
  const map = new Map<string, Group>();
  for (const order of orders) {
    for (const line of order.lines) {
      if (itemId && line.itemId !== itemId) continue;
      const group = map.get(line.itemId) ?? {
        itemId: line.itemId,
        sku: line.sku,
        item: line.item,
        unit: line.unit,
        orderIds: new Set<string>(),
        quantity: new Decimal(0),
        discount: new Decimal(0),
        net: new Decimal(0),
        tax: new Decimal(0),
        total: new Decimal(0),
      };
      group.orderIds.add(order.id);
      group.quantity = group.quantity.plus(line.quantity);
      group.discount = group.discount.plus(line.discount);
      group.net = group.net.plus(line.net);
      group.tax = group.tax.plus(line.tax);
      group.total = group.total.plus(line.total);
      map.set(line.itemId, group);
    }
  }
  return [...map.values()]
    .sort((a, b) => b.total.comparedTo(a.total) || a.item.localeCompare(b.item))
    .map((group) => ({
      values: {
        sku: group.sku,
        item: group.item,
        unit: group.unit,
        orders: String(group.orderIds.size),
        quantity: quantityText(group.quantity),
        discount: moneyText(group.discount),
        net: moneyText(group.net),
        tax: moneyText(group.tax),
        total: moneyText(group.total),
      },
      link: { type: "item", id: group.itemId },
    }));
}

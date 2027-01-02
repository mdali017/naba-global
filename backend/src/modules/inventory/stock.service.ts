import { Prisma } from "../../generated/prisma/client.js";
import type { ItemType } from "../../generated/prisma/enums.js";
import { fromDate } from "../../lib/dates.js";
import { costText, Decimal, moneyText, quantityText } from "../../lib/money.js";
import { pageMeta, toSkipTake } from "../../lib/pagination.js";
import { prisma } from "../../lib/prisma.js";
import { averageCost } from "../../services/stock.service.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { dealerScope } from "../dealers/dealers.repository.js";
import { getProduct, visibleTypes } from "../products/products.service.js";
import { computeOrderDisplayStates } from "../orders/orders.service.js";
import type { ListStockQuery, StockCardQuery } from "./inventory.schema.js";

const seesCost = (auth: AuthContext) => auth.permissions.includes("cost.view");

type StockRow = {
  id: string;
  sku: string;
  name: string;
  type: ItemType;
  size: string | null;
  shade: string | null;
  unit: string;
  minStock: string;
  defaultCost: string;
  quantity: string;
  reserved: string;
  value: string;
  total: number;
};

/** Text for LIKE, where % and _ in what the user typed mean themselves. */
const contains = (text: string) => `%${text.replace(/[\\%_]/g, "\\$&")}%`;

/** Every item with what is in stock. One that is switched off only counts while some of it is left. */
const stockPerItem = ({ companyId }: AuthContext, types: ItemType[], filter = Prisma.empty) => Prisma.sql`
  SELECT i.id, i.sku, i.name, i.type, z.name AS size, h.name AS shade, u.name AS unit,
         i.min_stock, i.default_cost, coalesce(sum(b.quantity), 0) AS quantity,
         coalesce(sum(b.reserved), 0) AS reserved, coalesce(sum(b.value), 0) AS value
  FROM erp.items i
  JOIN erp.master_values u ON u.id = i.unit_id
  LEFT JOIN erp.master_values z ON z.id = i.size_id
  LEFT JOIN erp.master_values h ON h.id = i.shade_id
  LEFT JOIN erp.stock_balances b ON b.company_id = i.company_id AND b.item_id = i.id
  WHERE i.company_id = ${companyId}::uuid
    AND i.type::text = ANY(${types})
    AND (i.is_active OR b.quantity > 0) ${filter}
  GROUP BY i.id, z.name, h.name, u.name`;
const isLow = Prisma.sql`quantity - reserved < min_stock`;

/** The number of items in the list below with the filter for low stock, for the notices. */
export const countLowStock = (auth: AuthContext) => Prisma.sql`
  SELECT count(*) FROM (${stockPerItem(auth, visibleTypes(auth))}) stock WHERE ${isLow}`;

/** Stock of every active item. The filter for low stock needs the balances, so this is one query. */
export async function listStock(
  auth: AuthContext,
  query: ListStockQuery,
  page: { skip: number; take: number } = toSkipTake(query),
) {
  const { search, type, categoryId, low, sort, order } = query;
  const types = visibleTypes(auth).filter((item) => !type || item === type);
  const sorts = {
    name: Prisma.sql`lower(name)`,
    sku: Prisma.sql`lower(sku)`,
    available: Prisma.sql`quantity - reserved`,
  };
  const filter = Prisma.sql`
    ${categoryId ? Prisma.sql`AND i.category_id = ${categoryId}::uuid` : Prisma.empty}
    ${search ? Prisma.sql`AND (i.name ILIKE ${contains(search)} OR i.sku ILIKE ${contains(search)})` : Prisma.empty}`;
  const rows = await prisma.$queryRaw<StockRow[]>`
    SELECT id::text, sku, name, type::text, size, shade, unit, min_stock::text AS "minStock",
           default_cost::text AS "defaultCost",
           quantity::text, reserved::text, value::text, count(*) OVER ()::int AS total
    FROM (${stockPerItem(auth, types, filter)}) stock
    ${low ? Prisma.sql`WHERE ${isLow}` : Prisma.empty}
    ORDER BY ${sorts[sort]} ${order === "asc" ? Prisma.sql`ASC` : Prisma.sql`DESC`}, id
    LIMIT ${page.take} OFFSET ${page.skip}`;

  const itemIds = rows.map((row) => row.id);
  const processingByItem = new Map<string, { orderIds: Set<string>; quantity: Decimal }>();
  if (itemIds.length > 0) {
    const candidateOrders = await prisma.salesOrder.findMany({
      where: {
        companyId: auth.companyId,
        status: { not: "CANCELLED" },
        lines: { some: { itemId: { in: itemIds } } },
      },
      select: {
        id: true,
        number: true,
        dealerId: true,
        status: true,
        total: true,
        lines: {
          where: { itemId: { in: itemIds } },
          select: { itemId: true, quantity: true, factor: true },
        },
      },
    });
    const states = await computeOrderDisplayStates(prisma, auth.companyId, candidateOrders);
    for (const order of candidateOrders) {
      if (states.get(order.id)?.displayStatus !== "PROCESSING") continue;
      for (const line of order.lines) {
        const entry = processingByItem.get(line.itemId) ?? {
          orderIds: new Set<string>(),
          quantity: new Decimal(0),
        };
        entry.orderIds.add(order.id);
        entry.quantity = entry.quantity.plus(new Decimal(line.quantity).times(line.factor));
        processingByItem.set(line.itemId, entry);
      }
    }
  }

  const data = rows.map(({ total, quantity, reserved, value, minStock, defaultCost, ...row }) => {
    const stock = {
      quantity: new Decimal(quantity),
      reserved: new Decimal(reserved),
      available: new Decimal(quantity).minus(reserved),
      value: new Decimal(value),
    };
    const proc = processingByItem.get(row.id);
    return {
      ...row,
      minStock: quantityText(minStock),
      quantity: quantityText(stock.quantity),
      reserved: quantityText(stock.reserved),
      available: quantityText(stock.available),
      isLow: stock.available.lt(minStock),
      processingOrders: proc?.orderIds.size ?? 0,
      processingQuantity: quantityText(proc?.quantity ?? 0),
      ...(seesCost(auth) && {
        value: moneyText(stock.value),
        averageCost: costText(averageCost(stock, 0)),
        defaultCost: costText(defaultCost),
      }),
    };
  });
  return { data, meta: pageMeta(query, rows[0]?.total ?? 0) };
}

/** High-level KPI summary matching the active type filter on the Inventory page. */
export async function getStockSummary(auth: AuthContext, type?: ItemType) {
  const types = visibleTypes(auth).filter((item) => !type || item === type);
  const [row] = await prisma.$queryRaw<
    {
      totalProducts: number;
      inStockCount: number;
      lowStockCount: number;
      outOfStockCount: number;
      totalQuantity: string;
      totalValue: string;
    }[]
  >`
    SELECT count(*)::int AS "totalProducts",
           count(*) FILTER (WHERE quantity > 0)::int AS "inStockCount",
           count(*) FILTER (WHERE ${isLow})::int AS "lowStockCount",
           count(*) FILTER (WHERE quantity <= 0)::int AS "outOfStockCount",
           coalesce(sum(quantity), 0)::text AS "totalQuantity",
           coalesce(sum(value), 0)::text AS "totalValue"
    FROM (${stockPerItem(auth, types)}) stock`;
  const summary = row!;
  return {
    totalProducts: summary.totalProducts,
    inStockCount: summary.inStockCount,
    lowStockCount: summary.lowStockCount,
    outOfStockCount: summary.outOfStockCount,
    totalQuantity: quantityText(summary.totalQuantity),
    ...(seesCost(auth) && { totalValue: moneyText(summary.totalValue) }),
  };
}

type CardRow = {
  id: string;
  date: Date;
  kind: string;
  sourceType: string;
  sourceId: string;
  sourceNumber: string | null;
  isReversal: boolean;
  quantity: string;
  value: string;
  balance: string;
  balanceValue: string;
  total: number;
};

/** Deliveries and returns of dealers that someone may not see. Only their numbers count on the card. */
async function findHiddenSources(auth: AuthContext, rows: CardRow[]) {
  const { companyId } = auth;
  const idsOf = (type: string) =>
    rows.filter((row) => row.sourceType === type).map((row) => row.sourceId);
  const [challans, notes] = [idsOf("challan"), idsOf("creditNote")];
  if (!auth.assignedOnly || challans.length + notes.length === 0) return new Set<string>();
  const dealer = dealerScope(auth);
  const seen = [
    ...(await prisma.delivery.findMany({
      where: { companyId, id: { in: challans }, order: { dealer } },
      select: { id: true },
    })),
    ...(await prisma.salesReturn.findMany({
      where: { companyId, id: { in: notes }, dealer },
      select: { id: true },
    })),
  ];
  const hidden = new Set([...challans, ...notes]);
  for (const { id } of seen) hidden.delete(id);
  return hidden;
}

/** Every movement of one item with the stock after it, and what there was before and after the period. */
export async function getStockCard(auth: AuthContext, itemId: string, query: StockCardQuery) {
  const product = await getProduct(auth, itemId);
  const { companyId } = auth;
  const { from, to } = query;
  const { skip, take } = toSkipTake(query);
  const inPeriod = Prisma.sql`
    (${from ?? null}::date IS NULL OR date >= ${from ?? null}::date)
    AND (${to ?? null}::date IS NULL OR date <= ${to ?? null}::date)`;

  const rows = await prisma.$queryRaw<CardRow[]>`
    SELECT id::text, date, kind, source_type AS "sourceType", source_id::text AS "sourceId",
           source_number AS "sourceNumber", reversal_of_id IS NOT NULL AS "isReversal",
           quantity::text, value::text, balance::text, balance_value::text AS "balanceValue",
           count(*) OVER ()::int AS total
    FROM (
      SELECT *, sum(quantity) OVER w AS balance, sum(value) OVER w AS balance_value
      FROM erp.stock_movements
      WHERE company_id = ${companyId}::uuid AND item_id = ${itemId}::uuid
      WINDOW w AS (ORDER BY date, created_at, id)
    ) card
    WHERE ${inPeriod}
    ORDER BY date, created_at, id
    LIMIT ${take} OFFSET ${skip}`;
  const [sums] = await prisma.$queryRaw<
    { opening: string; openingValue: string; stockIn: string; stockOut: string; closingValue: string }[]
  >`
    SELECT coalesce(sum(quantity) FILTER (WHERE date < ${from ?? null}::date), 0)::text AS opening,
           coalesce(sum(value) FILTER (WHERE date < ${from ?? null}::date), 0)::text AS "openingValue",
           coalesce(sum(quantity) FILTER (WHERE quantity > 0 AND ${inPeriod}), 0)::text AS "stockIn",
           coalesce(-sum(quantity) FILTER (WHERE quantity < 0 AND ${inPeriod}), 0)::text AS "stockOut",
           coalesce(sum(value) FILTER (WHERE ${to ?? null}::date IS NULL OR date <= ${to ?? null}::date), 0)::text
             AS "closingValue"
    FROM erp.stock_movements
    WHERE company_id = ${companyId}::uuid AND item_id = ${itemId}::uuid`;

  const hidden = await findHiddenSources(auth, rows);
  const withCost = seesCost(auth);
  const { opening, openingValue, stockIn, stockOut, closingValue } = sums!;
  const { id, sku, name, unit, minStock, stock } = product;
  return {
    data: {
      item: { id, sku, name, unit, minStock, stock },
      opening: quantityText(opening),
      stockIn: quantityText(stockIn),
      stockOut: quantityText(stockOut),
      closing: quantityText(new Decimal(opening).plus(stockIn).minus(stockOut)),
      ...(withCost && {
        openingValue: moneyText(openingValue),
        closingValue: moneyText(closingValue),
      }),
      movements: rows.map(({ total, date, quantity, value, balance, balanceValue, ...row }) => ({
        ...row,
        ...(hidden.has(row.sourceId) && { sourceId: null, sourceNumber: null }),
        date: fromDate(date),
        quantity: quantityText(quantity),
        balance: quantityText(balance),
        ...(withCost && { value: moneyText(value), balanceValue: moneyText(balanceValue) }),
      })),
    },
    meta: pageMeta(query, rows[0]?.total ?? 0),
  };
}

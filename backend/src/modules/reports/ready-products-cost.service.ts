import { Prisma } from "../../generated/prisma/client.js";
import { costText, Decimal, moneyText, quantityText, roundMoney, sum } from "../../lib/money.js";
import { prisma } from "../../lib/prisma.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { type EnrichedOrder, loadEnrichedOrders } from "./order-sales.service.js";
import { between, itemJoins, itemName, only } from "./parts.js";
import type { ReportQuery } from "./reports.schema.js";

const { sql } = Prisma;

type RawReadyProduct = {
  id: string;
  sku: string;
  item: string;
  unit: string;
  is_active: boolean;
  default_cost: string;
  dealer_price: string;
  stock_qty: string;
  reserved_qty: string;
  stock_value: string;
  stock_in_qty: string;
  stock_in_valued_qty: string;
  stock_in_valued_amt: string;
  has_period_move: boolean;
};

export type ReadyProductCostRow = {
  id: string;
  sku: string;
  item: string;
  unit: string;
  isActive: boolean;
  stockInQty: string;
  stockQty: string;
  availableQty: string;
  dealerPrice: string;
  soldQty?: string;
  salesRevenue?: string;
  /** Weighted-average stock cost per unit (falls back to defaultCost when stock value is 0). */
  mfgUnitCost?: string;
  costBasis?: "AVERAGE" | "MFG" | "NONE";
  /** Latest manufacturing cost stored on the product (used for future stock-ins if blank). */
  latestMfgCost?: string;
  ledgerStockValue?: string;
  stockInCost?: string;
  /** Exact weighted-average stock cost (uses ledger value when > 0, else qty * defaultCost). */
  totalMfgCost?: string;
  stockAtDealerPrice?: string;
  soldMfgCost?: string;
  unitMargin?: string | null;
  expectedStockProfit?: string;
  profitLoss?: string;
};

/**
 * Exact cost of one order line:
 * 1) Posted InvoiceLine COGS for delivered quantity,
 * 2) Locked SalesOrderLine weighted-average snapshot for undelivered/un-invoiced quantity,
 * 3) Fallback to the item's current unit cost only for legacy orders without a snapshot.
 */
export function costOfOrderLine(
  order: EnrichedOrder,
  line: EnrichedOrder["lines"][number],
  fallbackUnitCost: Decimal,
): Decimal {
  const invoiced = order.invoicedByItem.get(line.itemId);
  if (invoiced && invoiced.qty.gt(0)) {
    const remainingQty = Decimal.max(line.quantity.minus(invoiced.qty), 0);
    const remainingUnit = line.unitCost ?? fallbackUnitCost;
    return roundMoney(invoiced.cost.plus(remainingQty.times(remainingUnit)));
  }
  if (line.costAmount !== null) return line.costAmount;
  return roundMoney(line.quantity.times(fallbackUnitCost));
}

/**
 * Every Ready product (`FINISHED_GOOD`) only — never raw materials or packaging.
 * Uses Weighted Average Cost (matching the ERP stock ledger & SRD) for current stock,
 * and locked order/invoice cost snapshots for sold items so later cost updates never
 * retroactively rewrite past order profit/loss.
 */
export async function loadReadyProductsCost(
  auth: AuthContext,
  query: Pick<ReportQuery, "from" | "to" | "itemId">,
): Promise<ReadyProductCostRow[]> {
  const { companyId, permissions } = auth;
  const seesCost = permissions.includes("cost.view");
  const seesProfit = permissions.includes("profit.view");
  const seesOrders = permissions.includes("orders.view");

  const [rows, orders] = await Promise.all([
    prisma.$queryRaw<RawReadyProduct[]>`
      SELECT
        it.id::text AS id,
        it.sku,
        ${itemName} AS item,
        un.name AS unit,
        it.is_active,
        it.default_cost::text AS default_cost,
        it.dealer_price::text AS dealer_price,
        coalesce(b.quantity, 0)::text AS stock_qty,
        coalesce(b.reserved, 0)::text AS reserved_qty,
        coalesce(b.value, 0)::text AS stock_value,
        coalesce(mv.stock_in_qty, 0)::text AS stock_in_qty,
        coalesce(mv.stock_in_valued_qty, 0)::text AS stock_in_valued_qty,
        coalesce(mv.stock_in_valued_amt, 0)::text AS stock_in_valued_amt,
        (mv.item_id IS NOT NULL) AS has_period_move
      FROM erp.items it ${itemJoins}
      LEFT JOIN (
        SELECT item_id, sum(quantity) AS quantity, sum(reserved) AS reserved, sum(value) AS value
        FROM erp.stock_balances
        WHERE company_id = ${companyId}::uuid
        GROUP BY item_id
      ) b ON b.item_id = it.id
      LEFT JOIN (
        SELECT
          m.item_id,
          sum(m.quantity) AS stock_in_qty,
          sum(m.quantity) FILTER (WHERE m.value > 0) AS stock_in_valued_qty,
          sum(m.value) FILTER (WHERE m.value > 0) AS stock_in_valued_amt
        FROM erp.stock_movements m
        WHERE m.company_id = ${companyId}::uuid
          AND m.reversal_of_id IS NULL
          AND NOT EXISTS (
            SELECT 1 FROM erp.stock_movements rev
            WHERE rev.company_id = m.company_id AND rev.reversal_of_id = m.id
          )
          AND m.kind IN ('opening', 'output', 'count')
          AND m.quantity > 0
          AND ${between(sql`m.date`, query)}
        GROUP BY m.item_id
      ) mv ON mv.item_id = it.id
      WHERE it.company_id = ${companyId}::uuid
        AND it.type = 'FINISHED_GOOD'
        AND (it.is_active OR coalesce(b.quantity, 0) > 0 OR mv.item_id IS NOT NULL)
        ${only(sql`it.id`, query.itemId)}
      ORDER BY lower(it.name), lower(it.sku)`,
    seesOrders
      ? loadEnrichedOrders(auth, { from: query.from, to: query.to, itemId: query.itemId })
      : undefined,
  ]);

  // Pre-compute each product's weighted-average fallback cost once before summing order lines.
  const fallbackByItem = new Map<string, Decimal>();
  for (const row of rows) {
    const stockQty = new Decimal(row.stock_qty);
    const stockValue = new Decimal(row.stock_value);
    const defaultCost = new Decimal(row.default_cost);
    const hasStockAvg = stockQty.gt(0) && stockValue.gt(0);
    const fallback = hasStockAvg
      ? stockValue.dividedBy(stockQty)
      : defaultCost.gt(0)
        ? defaultCost
        : new Decimal(0);
    fallbackByItem.set(row.id, fallback);
  }

  // Aggregate active order sales (Processing + Complete) per Ready product using locked costs.
  const soldByItem = new Map<string, { qty: Decimal; net: Decimal; cost: Decimal }>();
  for (const order of orders ?? []) {
    if (order.displayStatus === "CANCELLED") continue;
    for (const line of order.lines) {
      if (query.itemId && line.itemId !== query.itemId) continue;
      const fallback = fallbackByItem.get(line.itemId) ?? new Decimal(0);
      const entry = soldByItem.get(line.itemId) ?? {
        qty: new Decimal(0),
        net: new Decimal(0),
        cost: new Decimal(0),
      };
      entry.qty = entry.qty.plus(line.quantity);
      entry.net = entry.net.plus(line.net);
      entry.cost = entry.cost.plus(costOfOrderLine(order, line, fallback));
      soldByItem.set(line.itemId, entry);
    }
  }

  return rows.map((row) => {
    const stockQty = new Decimal(row.stock_qty);
    const reservedQty = new Decimal(row.reserved_qty);
    const stockValue = new Decimal(row.stock_value);
    const defaultCost = new Decimal(row.default_cost);
    const dealerPrice = new Decimal(row.dealer_price);
    const stockInQty = new Decimal(row.stock_in_qty);
    const stockInValuedQty = new Decimal(row.stock_in_valued_qty);
    const stockInValuedAmt = new Decimal(row.stock_in_valued_amt);

    const hasStockAvg = stockQty.gt(0) && stockValue.gt(0);
    // Weighted Average Cost from actual stock ledger when stocked with value;
    // falls back to latest manufacturing cost (`defaultCost`) when out of stock or legacy 0-value stock.
    const unitCost = hasStockAvg
      ? stockValue.dividedBy(stockQty)
      : defaultCost.gt(0)
        ? defaultCost
        : new Decimal(0);
    const costBasis: "AVERAGE" | "MFG" | "NONE" = hasStockAvg
      ? "AVERAGE"
      : defaultCost.gt(0)
        ? "MFG"
        : "NONE";

    const unvaluedInQty = Decimal.max(stockInQty.minus(stockInValuedQty), 0);
    const stockInCost = roundMoney(stockInValuedAmt.plus(unvaluedInQty.times(unitCost)));
    const totalMfgCost = hasStockAvg ? stockValue : roundMoney(stockQty.times(unitCost));
    const stockAtDealerPrice = roundMoney(stockQty.times(dealerPrice));
    const expectedStockProfit = stockAtDealerPrice.minus(totalMfgCost);

    const sold = soldByItem.get(row.id) ?? {
      qty: new Decimal(0),
      net: new Decimal(0),
      cost: new Decimal(0),
    };
    const profitLoss = sold.net.minus(sold.cost);

    return {
      id: row.id,
      sku: row.sku,
      item: row.item,
      unit: row.unit,
      isActive: row.is_active,
      stockInQty: quantityText(stockInQty),
      stockQty: quantityText(stockQty),
      availableQty: quantityText(stockQty.minus(reservedQty)),
      dealerPrice: moneyText(dealerPrice),
      ...(seesOrders && {
        soldQty: quantityText(sold.qty),
        salesRevenue: moneyText(sold.net),
      }),
      ...(seesCost && {
        mfgUnitCost: costText(unitCost),
        costBasis,
        latestMfgCost: costText(defaultCost),
        ledgerStockValue: moneyText(stockValue),
        stockInCost: moneyText(stockInCost),
        totalMfgCost: moneyText(totalMfgCost),
        stockAtDealerPrice: moneyText(stockAtDealerPrice),
        ...(seesOrders && { soldMfgCost: moneyText(sold.cost) }),
      }),
      ...(seesProfit && {
        unitMargin: unitCost.gt(0) ? moneyText(dealerPrice.minus(unitCost)) : null,
        expectedStockProfit: moneyText(expectedStockProfit),
        ...(seesOrders && { profitLoss: moneyText(profitLoss) }),
      }),
    };
  });
}

export function summarizeReadyProducts(
  rows: ReadyProductCostRow[],
  seesCost: boolean,
  seesProfit: boolean,
  seesOrders: boolean,
) {
  const totalMfgCost = sum(rows.map((r) => r.totalMfgCost ?? 0));
  const stockAtDealerPrice = sum(rows.map((r) => r.stockAtDealerPrice ?? 0));
  const ledgerStockValue = sum(rows.map((r) => r.ledgerStockValue ?? 0));
  const stockInCost = sum(rows.map((r) => r.stockInCost ?? 0));
  const salesRevenue = sum(rows.map((r) => r.salesRevenue ?? 0));
  const soldMfgCost = sum(rows.map((r) => r.soldMfgCost ?? 0));
  const profitLoss = salesRevenue.minus(soldMfgCost);
  const profitMarginPercent =
    seesProfit && seesOrders && salesRevenue.gt(0)
      ? roundMoney(profitLoss.times(100).dividedBy(salesRevenue)).toFixed(2)
      : null;

  return {
    totalCount: rows.length,
    withStockCount: rows.filter((row) => new Decimal(row.stockQty).gt(0)).length,
    stockedInPeriodCount: rows.filter((row) => new Decimal(row.stockInQty).gt(0)).length,
    ...(seesOrders && { salesRevenue: moneyText(salesRevenue) }),
    ...(seesCost && {
      stockInCost: moneyText(stockInCost),
      totalMfgCost: moneyText(totalMfgCost),
      stockAtDealerPrice: moneyText(stockAtDealerPrice),
      ledgerStockValue: moneyText(ledgerStockValue),
      ledgerDiffers: !totalMfgCost.equals(ledgerStockValue),
      ...(seesOrders && { soldMfgCost: moneyText(soldMfgCost) }),
    }),
    ...(seesProfit && {
      expectedStockProfit: moneyText(stockAtDealerPrice.minus(totalMfgCost)),
      ...(seesOrders && {
        profitLoss: moneyText(profitLoss),
        profitMarginPercent,
      }),
    }),
  };
}

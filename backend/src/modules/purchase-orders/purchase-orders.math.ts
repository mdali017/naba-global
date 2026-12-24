import { Decimal, type DecimalValue, roundMoney, sum } from "../../lib/money.js";

type Line = {
  quantity: DecimalValue;
  unitCost: DecimalValue;
  discount: DecimalValue;
  taxRate: DecimalValue;
};

/** What a line costs before tax. */
export const netOf = (line: Line) =>
  roundMoney(new Decimal(line.quantity).times(line.unitCost)).minus(line.discount);

export const taxOf = (line: Line) => roundMoney(netOf(line).times(line.taxRate).dividedBy(100));

export function orderTotals(lines: Line[], landedCost: DecimalValue) {
  const net = sum(lines.map(netOf));
  const tax = sum(lines.map(taxOf));
  return { net, tax, landedCost: new Decimal(landedCost), total: net.plus(tax).plus(landedCost) };
}

/**
 * What each line puts into stock: its own cost and its share of the landed cost, by value.
 * Goods that cost nothing share it equally.
 */
export function stockCosts(lines: Line[], landedCost: DecimalValue) {
  const nets = lines.map(netOf);
  const total = sum(nets);
  return nets.map((net) => {
    const share = total.isZero() ? new Decimal(1).dividedBy(nets.length) : net.dividedBy(total);
    return net.plus(share.times(landedCost));
  });
}

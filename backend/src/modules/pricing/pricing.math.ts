import { Decimal, type DecimalValue, roundMoney, sum } from "../../lib/money.js";

export type Rule = {
  name: string;
  target: "LINE" | "ORDER";
  kind: "PERCENT" | "AMOUNT";
  value: DecimalValue;
  itemId: string | null;
  categoryId: string | null;
  minAmount: DecimalValue;
  maxAmount: DecimalValue | null;
  stackable: boolean;
};

export type PriceLine = {
  itemId: string;
  categoryId: string | null;
  quantity: DecimalValue;
  /** Stock units per unit of the line. */
  factor: DecimalValue;
  unitPrice: DecimalValue;
  /** Given by hand, for the whole line. */
  manualDiscount: DecimalValue;
  /** Percent. */
  taxRate: DecimalValue;
};

export type PriceTerms = {
  pricesIncludeVat: boolean;
  /** Only rules for this dealer and day, the most important first. */
  rules: Rule[];
  /** Given by hand on the whole order. */
  orderDiscount: DecimalValue;
  transportCharge: DecimalValue;
};

/** VAT inside or on top of an amount, and the amount without it. */
export function splitTax(amount: DecimalValue, taxRate: DecimalValue, pricesIncludeVat: boolean) {
  const value = new Decimal(amount);
  const rate = new Decimal(taxRate);
  const base = pricesIncludeVat ? rate.plus(100) : 100;
  const tax = roundMoney(value.times(rate).dividedBy(base));
  return { net: pricesIncludeVat ? value.minus(tax) : value, tax };
}

/**
 * Rules one after the other, each on what is left. The first that fits is always given. More are
 * only added while every one of them says it can be combined.
 */
function applyRules(rules: Rule[], amount: Decimal, units: Decimal) {
  const names: string[] = [];
  let left = amount;
  for (const rule of rules) {
    if (amount.lt(rule.minAmount) || (names.length > 0 && !rule.stackable)) continue;
    const wanted =
      rule.kind === "PERCENT"
        ? roundMoney(left.times(rule.value).dividedBy(100))
        : roundMoney(units.times(rule.value));
    left = left.minus(Decimal.min(wanted, left, rule.maxAmount ?? wanted));
    names.push(rule.name);
    if (!rule.stackable) break;
  }
  return { discount: amount.minus(left), names };
}

/** Shares an amount over parts by their size. The shares always add up to the whole amount. */
export function shareByValue(amount: DecimalValue, parts: Decimal[]) {
  const whole = sum(parts);
  if (whole.isZero()) return parts.map(() => new Decimal(0));
  let before = new Decimal(0);
  let given = new Decimal(0);
  return parts.map((part) => {
    before = before.plus(part);
    const upTo = roundMoney(new Decimal(amount).times(before).dividedBy(whole));
    const share = upTo.minus(given);
    given = upTo;
    return share;
  });
}

/**
 * Prices, discounts and VAT of an order. Returns "tooLarge" with the line (or null for the whole
 * order) when a discount by hand is more than the price.
 */
export function priceOrder(lines: PriceLine[], terms: PriceTerms) {
  const { rules, pricesIncludeVat } = terms;
  let tooLarge: { itemId: string | null } | undefined;

  const first = lines.map((line) => {
    const gross = roundMoney(new Decimal(line.quantity).times(line.unitPrice));
    const fitting = rules.filter(
      (rule) =>
        rule.target === "LINE" &&
        (!rule.itemId || rule.itemId === line.itemId) &&
        (!rule.categoryId || rule.categoryId === line.categoryId),
    );
    const units = new Decimal(line.quantity).times(line.factor);
    const { discount, names } = applyRules(fitting, gross, units);
    const left = gross.minus(discount).minus(line.manualDiscount);
    if (left.isNegative()) tooLarge ??= { itemId: line.itemId };
    return { gross, left, names };
  });

  const lefts = first.map((line) => line.left);
  const wholeOrder = applyRules(
    rules.filter((rule) => rule.target === "ORDER"),
    Decimal.max(sum(lefts), 0),
    new Decimal(1),
  );
  const orderDiscount = wholeOrder.discount.plus(terms.orderDiscount);
  if (orderDiscount.gt(sum(lefts))) tooLarge ??= { itemId: null };
  const shares = shareByValue(orderDiscount, lefts);

  const priced = first.map(({ gross, left, names }, index) => {
    const paid = left.minus(shares[index]!);
    const { net, tax } = splitTax(paid, lines[index]!.taxRate, pricesIncludeVat);
    return { gross, discount: gross.minus(paid), net, tax, rules: names };
  });
  const gross = sum(priced.map((line) => line.gross));
  const manual = sum(lines.map((line) => line.manualDiscount)).plus(terms.orderDiscount);
  const net = sum(priced.map((line) => line.net));
  const tax = sum(priced.map((line) => line.tax));
  return {
    tooLarge,
    lines: priced,
    rules: wholeOrder.names,
    gross,
    discount: sum(priced.map((line) => line.discount)),
    net,
    tax,
    total: net.plus(tax).plus(terms.transportCharge),
    /** How much of the price was taken off by hand, in percent. */
    manualPercent: gross.isZero() ? new Decimal(0) : manual.times(100).dividedBy(gross),
  };
}

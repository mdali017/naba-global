import { describe, expect, it } from "vitest";
import { sum } from "../../lib/money.js";
import { type PriceLine, priceOrder, type PriceTerms, type Rule } from "./pricing.math.js";

const line = (extra: Partial<PriceLine> = {}): PriceLine => ({
  itemId: "a",
  categoryId: "paint",
  quantity: "10",
  factor: 1,
  unitPrice: "100",
  manualDiscount: 0,
  taxRate: 0,
  ...extra,
});
const rule = (extra: Partial<Rule> = {}): Rule => ({
  name: "Rule",
  target: "LINE",
  kind: "PERCENT",
  value: 10,
  itemId: null,
  categoryId: null,
  minAmount: 0,
  maxAmount: null,
  stackable: false,
  ...extra,
});
const price = (lines: PriceLine[], terms: Partial<PriceTerms> = {}) => {
  const result = priceOrder(lines, {
    pricesIncludeVat: false,
    rules: [],
    orderDiscount: 0,
    transportCharge: 0,
    ...terms,
  });
  const { gross, discount, net, tax, total } = result;
  return {
    ...result,
    text: [gross, discount, net, tax, total].map((value) => value.toFixed(2)),
  };
};

describe("prices", () => {
  it("adds VAT on top, or takes it out of a price that includes it", () => {
    expect(price([line({ taxRate: 15 })]).text).toEqual(["1000.00", "0.00", "1000.00", "150.00", "1150.00"]);
    expect(price([line({ taxRate: 15, unitPrice: "115" })], { pricesIncludeVat: true }).text).toEqual(
      ["1150.00", "0.00", "1000.00", "150.00", "1150.00"],
    );
  });

  it("takes VAT from the price after all discounts, and none from transport", () => {
    const result = price([line({ taxRate: 15, manualDiscount: "100" })], {
      orderDiscount: "100",
      transportCharge: "50",
    });
    expect(result.text).toEqual(["1000.00", "200.00", "800.00", "120.00", "970.00"]);
    expect(result.manualPercent.toFixed(2)).toBe("20.00");
  });

  it("shares a discount on the order by value, to the last paisa", () => {
    const lines = ["1", "1", "1"].map((quantity, index) => line({ itemId: String(index), quantity }));
    const result = price(lines, { orderDiscount: "100" });
    expect(result.lines.map((entry) => entry.discount.toFixed(2))).toEqual(["33.33", "33.34", "33.33"]);
    expect(sum(result.lines.map((entry) => entry.net)).toFixed(2)).toBe("200.00");
  });
});

describe("discount rules", () => {
  it("gives only the most important one, unless they can be combined", () => {
    const first = rule({ name: "First", value: 10 });
    const second = rule({ name: "Second", value: 50 });
    expect(price([line()], { rules: [first, second] }).text[1]).toBe("100.00");

    // 10% of 1000, then 50% of the 900 that is left.
    const together = [first, second].map((entry) => ({ ...entry, stackable: true }));
    const result = price([line()], { rules: together });
    expect(result.text[1]).toBe("550.00");
    expect(result.lines[0]!.rules).toEqual(["First", "Second"]);

    // One that stands alone is not added to one that can be combined.
    expect(price([line()], { rules: [together[0]!, second] }).text[1]).toBe("100.00");
  });

  it("looks at item, category, smallest amount and highest discount", () => {
    const discountOf = (entry: Partial<Rule>) => price([line()], { rules: [rule(entry)] }).text[1];
    expect(discountOf({ itemId: "b" })).toBe("0.00");
    expect(discountOf({ categoryId: "paint" })).toBe("100.00");
    expect(discountOf({ categoryId: "glue" })).toBe("0.00");
    expect(discountOf({ minAmount: "1000.01" })).toBe("0.00");
    expect(discountOf({ maxAmount: "75" })).toBe("75.00");
  });

  it("counts an amount per stock unit, and never gives more than the price", () => {
    const perUnit = rule({ kind: "AMOUNT", value: 5 });
    expect(price([line({ quantity: "2", factor: 12 })], { rules: [perUnit] }).text[1]).toBe("120.00");
    const tooMuch = rule({ kind: "AMOUNT", value: 500 });
    expect(price([line()], { rules: [tooMuch] }).text).toEqual(["1000.00", "1000.00", "0.00", "0.00", "0.00"]);
  });

  it("applies rules for a whole order after those for its lines", () => {
    const rules = [rule(), rule({ target: "ORDER", kind: "AMOUNT", value: 90, minAmount: "900" })];
    expect(price([line()], { rules }).text[1]).toBe("190.00");
  });

  it("says which discount by hand is larger than the price", () => {
    expect(price([line({ manualDiscount: "1000.01" })]).tooLarge).toEqual({ itemId: "a" });
    expect(price([line()], { orderDiscount: "1000.01" }).tooLarge).toEqual({ itemId: null });
    expect(price([line({ manualDiscount: "1000" })]).tooLarge).toBeUndefined();
  });
});

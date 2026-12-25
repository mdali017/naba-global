import { expect, it } from "vitest";
import { createFormatters } from "@/lib/formatters";
import { axisTicks } from "./axis-ticks";

it("goes from zero to above the highest value in round steps", () => {
  expect(axisTicks([21620, 15000])).toEqual([0, 5000, 10000, 15000, 20000, 25000]);
  expect(axisTicks([10000, 5000])).toEqual([0, 2000, 4000, 6000, 8000, 10000]);
  expect(axisTicks([0.7])).toEqual([0, 0.2, 0.4, 0.6, 0.8]);
});

it("goes below zero when a month did", () => {
  expect(axisTicks([-1200, 900])).toEqual([-1500, -1000, -500, 0, 500, 1000]);
  expect(axisTicks([-3])).toEqual([-3, -2, -1, 0]);
});

it("never needs a label that is rounded", () => {
  const { compact } = createFormatters("en");
  const size: Record<string, number> = { K: 1e3, L: 1e5, Cr: 1e7 };
  for (const highest of [7, 130, 1234, 16500, 87654, 432100, 1845000, 98765432, 5e9]) {
    for (const tick of axisTicks([highest])) {
      const [, digits = "", unit = ""] = /^([\d.,]+)([A-Za-z]*)$/.exec(compact(tick)) ?? [];
      const shown = Number(digits.replaceAll(",", "")) * (size[unit] ?? 1);
      expect(shown, `${tick} as ${compact(tick)}`).toBeCloseTo(tick, 3);
    }
  }
});

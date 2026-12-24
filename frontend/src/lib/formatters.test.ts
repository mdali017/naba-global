import { expect, it } from "vitest";
import { createFormatters } from "./formatters";

const en = createFormatters("en");
const bn = createFormatters("bn");

it("groups money in lakh and crore", () => {
  expect(en.money("1234567.50")).toBe("৳12,34,567.50");
  expect(bn.money("1234567.50")).toBe("১২,৩৪,৫৬৭.৫০৳");
});

it("keeps every digit of a large decimal string", () => {
  expect(en.money("9007199254740993.01")).toBe("৳9,00,71,99,25,47,40,993.01");
});

it("shows dates in Dhaka time", () => {
  expect(en.date("2026-12-23T19:00:00Z")).toBe("24 Dec 2026");
});

it("signs changes", () => {
  expect(en.change(0.082)).toBe("+8.2%");
  expect(en.change(-0.021)).toBe("-2.1%");
});

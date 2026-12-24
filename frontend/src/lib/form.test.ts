import { expect, it } from "vitest";
import { toAmount, trimAmount } from "./form";

it("reads amounts typed in either language, with or without separators", () => {
  expect(toAmount("1,23,456.50")).toBe("123456.50");
  expect(toAmount("১২,৩৪৫.৬০")).toBe("12345.60");
  expect(toAmount("")).toBe("0");
});

it("leaves out zeros that say nothing", () => {
  expect(trimAmount("20.0000")).toBe("20");
  expect(trimAmount("850.123000")).toBe("850.123");
  expect(trimAmount("100")).toBe("100");
  expect(trimAmount("0.00")).toBe("0");
});

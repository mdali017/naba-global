import { expect, it } from "vitest";
import { decimalOf, moneyText, netOf, percentOf, sum } from "./math";

it("calculates a purchase line as the API does, in either language", () => {
  const net = netOf({ quantity: "১০", unitCost: "১০০", discount: "100" });
  expect(moneyText(net)).toBe("900.00");
  expect(moneyText(percentOf(net, "15"))).toBe("135.00");
  // Halves round up, and nothing is lost the way 0.1 + 0.2 is.
  expect(moneyText(netOf({ quantity: "0.5", unitCost: "0.01", discount: "" }))).toBe("0.01");
  expect(sum(["0.1", "0.2"]).toString()).toBe("0.3");
});

it("treats what is not a number yet as zero", () => {
  for (const text of ["", "-", "abc", "1.2.3"]) expect(decimalOf(text).toString()).toBe("0");
});

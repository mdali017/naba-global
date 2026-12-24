import { expect, it } from "vitest";
import { shareOut } from "./share-out";

it("pays the first ones in full, then a part, then nothing", () => {
  expect(shareOut("100", ["50.00", "30.00", "100.00", "5.00"])).toEqual([
    "50.00",
    "30.00",
    "20.00",
    "0.00",
  ]);
  expect(shareOut("0.30", ["0.10", "0.10"])).toEqual(["0.10", "0.10"]);
});

import { describe, expect, it } from "vitest";
import type { Notice } from "./api";
import { allSeen, stillSeen, unseenOf } from "./seen";

const orders = (count: number): Notice => ({ key: "orders", count });
const lowStock: Notice = { key: "lowStock", count: 2 };

describe("the number on the bell", () => {
  it("counts everything until it was seen, and then only what is new", () => {
    expect(unseenOf([orders(1), lowStock], {})).toHaveLength(2);
    const seen = allSeen([orders(1), lowStock]);
    expect(unseenOf([orders(1), lowStock], seen)).toEqual([]);
    expect(unseenOf([orders(2), lowStock], seen)).toEqual([orders(2)]);
  });

  it("does not come back when some of the work is done", () => {
    expect(unseenOf([orders(1)], { orders: 3 })).toEqual([]);
  });

  it("comes back for the next one after the work was done", () => {
    const afterOne = stillSeen([orders(1)], { orders: 2, lowStock: 2 });
    expect(afterOne).toEqual({ orders: 1 });
    expect(unseenOf([orders(2)], afterOne)).toEqual([orders(2)]);
    const afterAll = stillSeen([], afterOne);
    expect(unseenOf([orders(1)], afterAll)).toEqual([orders(1)]);
  });

  it("does not take something new for seen while the list is closed", () => {
    expect(stillSeen([orders(5), lowStock], { orders: 2 })).toEqual({ orders: 2 });
  });
});

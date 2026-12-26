import { describe, expect, it } from "vitest";
import { backFrom, followTrail } from "./trail";

const visit = (...addresses: string[]) =>
  addresses.reduce<string[]>((trail, address) => followTrail(trail, address), []);

describe("the way back", () => {
  it("leads to the page before, with the filters it had", () => {
    expect(backFrom(visit("/orders", "/orders?status=PENDING", "/orders/1"))).toBe(
      "/orders?status=PENDING",
    );
    expect(backFrom(visit("/inventory/7", "/goods-receipts/2"))).toBe("/inventory/7");
  });

  it("skips a form that was left", () => {
    expect(backFrom(visit("/orders", "/orders/new", "/orders/1"))).toBe("/orders");
    expect(backFrom(visit("/orders", "/orders/1", "/orders/1/edit", "/orders/1"))).toBe("/orders");
  });

  it("leads out of a form to where it was opened", () => {
    expect(backFrom(visit("/purchase-orders/1", "/goods-receipts/new?order=1"))).toBe(
      "/purchase-orders/1",
    );
  });

  it("does not go in circles", () => {
    expect(backFrom(visit("/", "/orders", "/orders/1", "/orders"))).toBe("/");
  });

  it("leads to the page above after a reload", () => {
    expect(backFrom(["/orders/1/edit"])).toBe("/orders/1");
    expect(backFrom(["/orders/1"])).toBe("/orders");
    expect(backFrom(["/orders?page=2"])).toBe("/");
    expect(backFrom(["/platform/plans"])).toBe("/platform");
    expect(backFrom(["/platform/companies/1"])).toBe("/platform");
  });

  it("ends at the start pages", () => {
    expect(backFrom(visit("/orders", "/?period=today"))).toBeUndefined();
    expect(backFrom(["/platform"])).toBeUndefined();
  });

  it("remembers a limited number of pages", () => {
    expect(visit(...Array.from({ length: 50 }, (_, index) => `/orders/${index}`))).toHaveLength(20);
  });
});

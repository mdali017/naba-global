import { expect, it } from "vitest";
import { holdsAll, togglePermission } from "./access";

it("adds 'view' together with any other action", () => {
  expect(togglePermission([], "orders.approve", true)).toEqual(["orders.view", "orders.approve"]);
  expect(togglePermission(["orders.view"], "orders.create", true)).toEqual([
    "orders.view",
    "orders.create",
  ]);
});

it("removes the whole module with 'view', and nothing of other modules", () => {
  const selected = ["orders.view", "orders.approve", "ordersArchive.view", "dealers.view"];
  expect(togglePermission(selected, "orders.view", false)).toEqual([
    "ordersArchive.view",
    "dealers.view",
  ]);
  expect(togglePermission(selected, "orders.approve", false)).not.toContain("orders.approve");
});

it("knows which roles go beyond someone's own access", () => {
  const own = ["users.view", "users.create"];
  expect(holdsAll(own, { permissions: ["users.view"] })).toBe(true);
  expect(holdsAll(own, { permissions: ["users.view", "cost.view"] })).toBe(false);
});

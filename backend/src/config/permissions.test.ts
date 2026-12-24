import { describe, expect, it } from "vitest";
import { systemRoles } from "./permissions.js";

const { admin, accounts, sales, factory } = systemRoles;

describe("built-in roles follow the SRD", () => {
  it("hides cost, profit and financial reports from sales and factory", () => {
    for (const role of [sales, factory]) {
      expect(role.permissions).not.toContain("cost.view");
      expect(role.permissions).not.toContain("profit.view");
      expect(role.permissions).not.toContain("reports.view");
      expect(role.permissions).not.toContain("accounts.view");
    }
  });

  it("lets only the admin approve or reverse", () => {
    const sensitive = /\.(approve|reverse)$/;
    for (const role of [accounts, sales, factory]) {
      expect(role.permissions.filter((permission) => sensitive.test(permission))).toEqual([]);
    }
    expect(admin.permissions).toContain("orders.approve");
  });

  it("lets accounts, but not sales, post a collection", () => {
    expect(accounts.permissions).toContain("payments.post");
    expect(sales.permissions).toContain("payments.create");
    expect(sales.permissions).not.toContain("payments.post");
  });
});

import { expect, type Page, test } from "@playwright/test";
import { rowOf, unique } from "./helpers";
import { proof } from "./proof";
import { sessionFile } from "./users";

const main = (page: Page) => page.getByRole("main");
const back = (page: Page) => main(page).getByRole("link", { name: "Back" });
const message = (page: Page) => page.getByRole("alertdialog", { name: "Success!" });

test.describe("finding the way", () => {
  test.use({ storageState: sessionFile("admin") });

  test("every page has a way back, with the filters of the list", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Dashboard");
    await expect(back(page)).toHaveCount(0);

    await page.goto("/suppliers?status=active");
    await rowOf(page, "Sample Chemicals").getByRole("button", { name: "View Sample Chemicals" }).click();
    await page.getByRole("dialog", { name: "Sample Chemicals" }).getByRole("link", { name: "Open" }).click();
    await expect(page).toHaveURL(/\/suppliers\/[0-9a-f-]{36}$/);
    await back(page).click();
    await expect(page).toHaveURL("/suppliers?status=active");
    await back(page).click();
    await expect(page).toHaveURL("/");
  });

  test("the menu opens one group at a time", async ({ page }) => {
    await page.goto("/employees");
    const menu = page.getByRole("navigation", { name: "Main menu" });
    const group = (name: string) => menu.getByRole("button", { name });
    const openGroups = menu.locator("button[aria-expanded=true]");
    await expect(openGroups).toHaveText(["People"]);

    await group("Finance").click();
    await expect(openGroups).toHaveText(["Finance"]);
    await group("Finance").click();
    await expect(openGroups).toHaveCount(0);
    await group("Sales").click();
    await menu.getByRole("link", { name: "Orders" }).click();
    await expect(page).toHaveURL("/orders");
    await expect(openGroups).toHaveText(["Sales"]);

    // A link outside the menu takes the menu along.
    await page.getByRole("banner").getByRole("button", { name: /^Notifications/ }).click();
    await page.locator("#notices").getByRole("link", { name: "Products low on stock" }).click();
    await expect(page).toHaveURL("/inventory?low=true");
    await expect(openGroups).toHaveCount(0);
    await expect(menu.getByRole("link", { name: "Inventory" })).toHaveAttribute("aria-current", "page");
  });

  test("a new record opens on top of its list, and says when it is saved", async ({ page }) => {
    const name = unique("Dialog Supplier");
    await page.goto("/suppliers?sort=name&order=desc");
    const list = page.url();
    const add = () => main(page).getByRole("link", { name: "Add supplier" }).click();
    const form = page.getByRole("dialog", { name: "Add supplier" });

    await add();
    await expect(page).toHaveURL("/suppliers/new");
    await expect(form).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(form).toHaveCount(0);
    await expect(page).toHaveURL(list);

    // Something was typed, so only the buttons close it.
    await add();
    await form.getByLabel("Name", { exact: true }).fill(name);
    await page.keyboard.press("Escape");
    await expect(form.getByLabel("Name", { exact: true })).toHaveValue(name);
    await form.getByRole("button", { name: "Cancel" }).click();
    await expect(form).toHaveCount(0);

    await add();
    await expect(form.getByLabel("Name", { exact: true })).toHaveValue("");
    await form.getByLabel("Name", { exact: true }).fill(name);
    await proof(page, "navigation/01-form-dialog");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(message(page)).toContainText("It has been added.");
    await expect(page).toHaveURL(list);
    await expect(rowOf(page, name)).toBeVisible();
    await expect(form).toHaveCount(0);
    // Nobody has to press anything.
    await expect(message(page)).toHaveCount(0);
  });

  test("a document goes on to its page, and back skips the form", async ({ page }) => {
    await page.goto("/accounts");
    await main(page).getByRole("link", { name: "Add entry" }).click();
    const form = page.getByRole("dialog", { name: "Add entry" });
    await form.getByLabel("Kind", { exact: true }).selectOption({ label: "Expense" });
    await form.getByLabel("Kind of expense").selectOption({ index: 1 });
    await form.getByLabel("What for").fill(unique("Dialog expense"));
    await form.getByLabel("Amount").fill("250");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(message(page)).toContainText(/VC-\d+ is saved\./);
    await message(page).getByRole("button", { name: "Done" }).click();
    await expect(page).toHaveURL(/\/accounts\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.goBack();
    await expect(page).toHaveURL("/accounts");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("a reload shows the same form as a page, and going back closes the dialog", async ({ page }) => {
    await page.goto("/");
    await main(page).getByRole("link", { name: "New order" }).click();
    await expect(page.getByRole("dialog", { name: "New order" })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.goForward();
    await expect(page.getByRole("dialog", { name: "New order" })).toBeVisible();

    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: "New order" })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await back(page).click();
    await expect(page).toHaveURL("/orders");
  });

  test("shows in the dialog why something was not saved", async ({ page }) => {
    await page.goto("/products");
    await main(page).getByRole("link", { name: "New product" }).click();
    const form = page.getByRole("dialog", { name: "New product" });
    await form.getByLabel("Name", { exact: true }).fill("Copy of the sample");
    await form.getByText("More details", { exact: true }).click();
    await form.getByLabel("SKU").fill("smp-rc-5l");
    await form.getByLabel("Unit", { exact: true }).selectOption({ label: "Bucket" });
    await form.getByRole("button", { name: "Save" }).click();
    await expect(form.getByRole("alert")).toContainText("already in use");
    await expect(form.getByRole("alert")).toBeInViewport();
    await expect(message(page)).toHaveCount(0);
  });
});

const lists = [
  "/products", "/inventory", "/inventory/adjustments", "/production", "/dealers", "/orders",
  "/deliveries", "/invoices", "/returns", "/payments", "/payments/dues", "/payments/refunds",
  "/pricing-rules/commissions", "/suppliers", "/purchase-orders", "/goods-receipts",
  "/goods-receipts/returns", "/supplier-bills", "/supplier-payments", "/accounts",
  "/accounts/journals", "/accounts/book", "/employees", "/salary-payments",
  "/salary-payments/payments", "/users", "/audit-log", "/reports/sales", "/reports/stock",
  "/finance/expenses", "/finance/sales-report", "/finance/net-profit", "/finance/production-report",
];

test.describe("filters", () => {
  test.use({ storageState: sessionFile("admin") });

  for (const width of [320, 768, 1024, 1366, 1700]) {
    test(`stay on one line at ${width}px, with a button for the rest`, async ({ page }) => {
      test.setTimeout(120_000);
      await page.setViewportSize({ width, height: 800 });
      for (const path of lists) {
        await page.goto(path);
        // Some filters, such as the dealers, come with the data.
        await page.waitForLoadState("networkidle");
        const line = page.locator(".filter-fields").first();
        await expect(line, path).toBeVisible();
        const all = await line.locator(":scope > *").count();
        const shown = () =>
          line.locator(":scope > *").evaluateAll((fields) =>
            fields.filter((field) => field.checkVisibility()).map((field) => Math.round(field.getBoundingClientRect().top)),
          );
        const closed = await shown();
        expect(new Set(closed).size, `${path}: lines`).toBe(1);
        const more = page.getByRole("button", { name: /^Filters/ });
        await expect(more, path).toHaveCount(closed.length < all ? 1 : 0);
        if (closed.length === all) continue;
        await more.click();
        expect((await shown()).length, `${path}: all of them`).toBe(all);
        await page.getByRole("button", { name: /^Hide filters/ }).click();
        expect((await shown()).length, path).toBe(closed.length);
      }
    });
  }

  test("the button counts what is in use, also when it is out of sight", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto("/products?type=RAW_MATERIAL&status=active&sort=name");
    await expect(page.getByRole("button", { name: "Filters 2 in use" })).toBeVisible();
    await proof(page, "navigation/02-filters-phone");
  });
});

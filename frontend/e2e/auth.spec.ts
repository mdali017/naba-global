import { expect, type Page } from "@playwright/test";
import { test } from "./helpers";
import { emailOf, password, sessionFile } from "./users";

async function fillAndSubmit(page: Page, email: string, secret: string) {
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(secret);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test("signing in returns to the page that was asked for, and signing out locks it", async ({ page }) => {
  await page.goto("/invoices");
  await expect(page).toHaveURL("/login?next=%2Finvoices");

  await fillAndSubmit(page, emailOf("admin"), password);
  await expect(page).toHaveURL("/invoices");
  await expect(page.getByRole("banner")).toContainText("Demo Company");

  await page.getByRole("button", { name: /Account menu/ }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL("/login");

  await page.goto("/invoices");
  await expect(page).toHaveURL(/\/login/);
});

test("a wrong password shows a clear message in the chosen language", async ({ page }) => {
  await page.goto("/login");
  await fillAndSubmit(page, "nobody@example.test", "wrong-password");
  await expect(page.getByText("The email or password is wrong.")).toBeVisible();

  await page.getByRole("button", { name: "বাংলা" }).click();
  await page.getByRole("button", { name: "লগইন করুন" }).click();
  await expect(page.getByText("ইমেইল বা পাসওয়ার্ড ভুল।")).toBeVisible();
});

test("a sign-in link cannot lead to another site", async ({ page }) => {
  await page.goto("/login?next=//evil.test");
  await fillAndSubmit(page, emailOf("admin"), password);
  await expect(page).toHaveURL("/");
});

test("a forged session cookie does not open the app", async ({ page, baseURL }) => {
  await page.context().addCookies([{ name: "naba_session", value: "forged", url: baseURL! }]);
  await page.goto("/");
  await expect(page).toHaveURL("/login");
});

test.describe("sales executive", () => {
  test.use({ storageState: sessionFile("sales") });

  test("sees only the permitted menu, actions and figures", async ({ page }) => {
    const response = await page.goto("/");
    const menu = page.getByRole("navigation", { name: "Main menu" });
    await expect(menu.getByRole("button", { name: "Sales" })).toBeVisible();
    for (const group of ["Purchase", "Finance", "People", "Administration"]) {
      await expect(menu.getByRole("button", { name: group })).toHaveCount(0);
    }

    await expect(page.getByText("Outstanding due")).toBeVisible();
    await expect(page.getByRole("link", { name: "Add expense" })).toHaveCount(0);
    for (const hidden of ["Profit this month", "3,12,000", "Stock value"]) {
      expect(await response!.text()).not.toContain(`>${hidden}`);
      await expect(page.getByText(hidden)).toHaveCount(0);
    }
  });

  test("cannot open a page by typing its address", async ({ page }) => {
    await page.goto("/accounts");
    await expect(page.getByText("You do not have access to this page")).toBeVisible();
  });
});

test.describe("factory manager", () => {
  test.use({ storageState: sessionFile("factory") });

  test("sees no sales or money totals", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByText("Products low on stock")).toBeVisible();
    await expect(page.getByRole("link", { name: "Add production" })).toBeVisible();
    for (const hidden of ["Outstanding due", "Sales and collections", "Cash and bank"]) {
      await expect(page.getByText(hidden)).toHaveCount(0);
    }
  });
});

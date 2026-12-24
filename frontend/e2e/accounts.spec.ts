import { expect, type Page, test } from "@playwright/test";
import { act, rowOf, unique } from "./helpers";
import { proof } from "./proof";
import { sessionFile } from "./users";

const card = (page: Page, label: string) =>
  page.getByRole("main").getByText(label, { exact: true }).first().locator("..");

test.describe("company admin", () => {
  test.use({ storageState: sessionFile("admin") });

  test("books an expense, and finds it in the cash book and the journals", async ({ page }) => {
    const [rent, title] = [unique("Office rent"), unique("Rent December")];
    await page.goto("/accounts/chart");
    await page.getByRole("button", { name: "Add account" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Name").fill(rent);
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(rowOf(page, rent)).toBeVisible();
    await proof(page, "accounts/01-chart");

    await page.goto("/accounts/new");
    await page.getByLabel("What for").fill(title);
    await page.getByLabel("Amount").fill("১২,৫০০");
    await page.getByLabel("Kind of expense").selectOption({ label: rent });
    await proof(page, "accounts/02-new-expense");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Waiting for approval")).toBeVisible();
    await act(page, "Approve");
    await expect(page.getByText("Posted", { exact: true })).toBeVisible();
    await expect(rowOf(page, rent)).toContainText("৳12,500.00");
    await proof(page, "accounts/03-expense");

    await page.goto("/accounts/book");
    await expect(rowOf(page, title)).toContainText("৳12,500.00");
    await proof(page, "accounts/04-cash-book");
    await page.goto(`/accounts/journals?search=${encodeURIComponent(title)}`);
    await expect(rowOf(page, title)).toContainText(`Debit: ${rent}`);
    await proof(page, "accounts/05-journals");
  });

  test("ticks the bank book off against the bank statement", async ({ page }) => {
    const title = unique("Investment");
    await page.goto("/accounts/new");
    await page.getByLabel("Kind", { exact: true }).selectOption({ label: "Owner's investment" });
    await page.getByLabel("What for").fill(title);
    await page.getByLabel("Amount").fill("50000");
    await page.getByLabel("Received in").selectOption({ label: "Sample Bank" });
    await page.getByRole("button", { name: "Save" }).click();
    await act(page, "Approve");
    await expect(page.getByText("Posted", { exact: true })).toBeVisible();
    await page.goto("/accounts/book");
    await page.getByLabel("Account", { exact: true }).selectOption({ label: "Sample Bank" });
    const line = rowOf(page, title);
    const statement = page.getByText("The bank statement should say").locator("../..");
    await expect(statement).not.toContainText("50,000.00");
    await line.getByLabel("Found").click();
    await expect(line.getByLabel("Found")).toBeChecked();
    await expect(statement).toContainText("৳50,000.00");
    await page.reload();
    await expect(line.getByLabel("Found")).toBeChecked();
    await proof(page, "accounts/06-bank-statement");
  });

  test("a journal by hand has to balance", async ({ page }) => {
    await page.goto("/accounts/new");
    await page.getByLabel("Kind", { exact: true }).selectOption({ label: "Journal by hand" });
    await page.getByLabel("What for").fill("VAT paid");
    const line = (number: number) => page.getByRole("group", { name: `Item ${number}` });
    await line(1).getByLabel("Account").selectOption({ label: "2200 VAT collected on sales" });
    await line(1).getByLabel("Debit").fill("100");
    await line(2).getByLabel("Account").selectOption({ label: "1000 Cash" });
    await line(2).getByLabel("Credit").fill("90");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText("They differ by 10.");
    await proof(page, "accounts/07-journal-does-not-balance");
    await line(2).getByLabel("Credit").fill("100");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Waiting for approval")).toBeVisible();
  });

  test("shows that the books agree before a month is closed", async ({ page }) => {
    await page.goto("/accounts/closing");
    await expect(page.getByText("No month is closed yet.")).toBeVisible();
    await expect(page.getByRole("cell", { name: "Agrees" })).toHaveCount(5);
    await proof(page, "accounts/08-closing");
  });
});

test.describe("accounts", () => {
  test.use({ storageState: sessionFile("accounts") });

  test("enters an owner's drawing, but cannot approve it", async ({ page }) => {
    await page.goto("/accounts/new");
    await page.getByLabel("Kind", { exact: true }).selectOption({ label: "Owner's drawing" });
    await page.getByLabel("What for").fill("Private");
    await page.getByLabel("Amount").fill("100");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Waiting for approval")).toBeVisible();
    await expect(page.getByRole("button", { name: "Approve" })).toHaveCount(0);
    await expect(card(page, "Kind")).toContainText("Owner's drawing");
  });
});

test.describe("sales", () => {
  test.use({ storageState: sessionFile("sales") });

  test("has no way into the accounts", async ({ page, request }) => {
    await page.goto("/accounts");
    await expect(page.getByText("You do not have access to this page")).toBeVisible();
    expect((await request.get("/api/v1/accounts/chart")).status()).toBe(403);
  });
});

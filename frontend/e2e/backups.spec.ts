import { expect, type Page, test } from "@playwright/test";
import { newDealer, newItem, onboard, rowOf, save, unique } from "./helpers";
import { proof } from "./proof";
import { sessionFile } from "./users";

const section = (page: Page, title: string) =>
  page.locator("section").filter({ has: page.getByRole("heading", { name: title, exact: true }) });

/**
 * Backups and restores go on after the answer. The test database takes one connection at a time, so
 * the page that follows them waits in line with everything else.
 */
const inBackground = { timeout: 20_000 };

test.describe("a company of its own", () => {
  test.use({ storageState: sessionFile("platform"), viewport: { width: 1280, height: 900 } });

  test("goes back to a backup, which the platform approves and switches over to", async ({
    page: platform,
    browser,
  }) => {
    const company = unique("Backup Company");
    const page = await onboard(platform, browser, company);
    await save(page, "/masters/unit", { name: "Piece" });
    const stock = { quantity: "10", unitCost: "250" };
    await newItem(page, "FINISHED_GOOD", "Roof Coat", stock, { dealerPrice: "400" });
    const kept = await newDealer(page, { openingBalance: "1500" });

    // The admin makes a backup, and then something goes wrong.
    await page.goto("/settings");
    await page.getByRole("link", { name: "Backups" }).click();
    await expect(page.getByText("No backup").or(page.getByText("Nothing to show yet"))).toBeVisible();
    await page.getByRole("button", { name: "Make a backup now" }).click();
    const backup = rowOf(page, "Second Owner").first();
    await expect(backup).toContainText("Complete", inBackground);
    const wrong = await newDealer(page, { openingBalance: "99999" });

    await backup.getByRole("link").click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^Backup of /);
    const compare = section(page, "What is in it");
    await expect(rowOf(page, "Dealers").first()).toContainText("+1");
    await expect(compare.getByRole("row").filter({ hasText: "Dealers owe us" })).toContainText(
      "+৳99,999.00",
    );
    await expect(compare.getByRole("row").filter({ hasText: "Stock value" })).toContainText("৳2,500.00");
    await proof(page, "backups/01-what-is-in-it");
    await page.getByLabel("Why do you want to go back?").fill("A wrong import this morning");
    await page.getByRole("button", { name: "Ask the platform" }).click();
    await expect(page).toHaveURL("/settings/backups");
    const request = section(page, "Requests to go back");
    await expect(request).toContainText("Waiting for the platform");
    await proof(page, "backups/02-asked");

    // The platform sees who asks and why, and nothing about the business.
    await platform.goto("/platform/restores?status=PENDING");
    const asked = rowOf(platform, company);
    await expect(asked).toContainText("A wrong import this morning");
    await expect(platform.getByRole("main")).not.toContainText("99,999");
    await proof(platform, "backups/03-platform-decides");
    await platform.goto("/platform/restores");
    await asked.getByRole("button", { name: "Approve" }).click();
    await platform.getByRole("dialog").getByRole("button", { name: "Approve" }).click();
    // The page follows it by itself.
    await expect(platform.getByRole("dialog")).toBeHidden();
    await expect(asked).toContainText("Copy is ready", inBackground);
    await expect(asked).toContainText("every total is the same");
    await proof(platform, "backups/04-copy-is-ready");

    // The copy cannot be used next to the original.
    const dialog = platform.getByRole("dialog");
    const step = async (name: "Activate" | "Suspend") => {
      await platform.getByRole("main").getByRole("button", { name }).click();
      await dialog.getByLabel("Reason").fill("Going back to the backup");
      await dialog.getByRole("button", { name }).click();
    };
    await asked.getByRole("link", { name: "Copy" }).click();
    await expect(platform.getByText(/^Copy from /)).toBeVisible();
    await step("Activate");
    await expect(dialog.getByRole("alert")).toContainText("Suspend that one first");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    const copy = platform.url();
    await platform.goto("/platform/restores");
    await asked.getByRole("link", { name: "Original" }).click();
    await step("Suspend");
    await expect(dialog).toBeHidden();
    await platform.goto(copy);
    await step("Activate");
    await expect(dialog).toBeHidden();
    await proof(platform, "backups/05-switched-over");

    // The same person signs in with the same password, and is back in the morning.
    await page.goto("/dealers");
    await expect(page).toHaveURL(/\/login/);
    const { email } = (await (await platform.request.get(`/api/v1${new URL(copy).pathname}`)).json()).data.admins[0];
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill("my-own-password");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("heading", { level: 1 })).not.toHaveText("Sign in");
    await page.goto("/dealers");
    await expect(rowOf(page, kept.name)).toBeVisible();
    await expect(rowOf(page, wrong.name)).toHaveCount(0);
    await page.goto("/settings/backups");
    await expect(page.getByRole("button", { name: "Make a backup now" })).toBeEnabled();
  });

  test("hears why the platform says no", async ({ page: platform, browser }) => {
    const company = unique("Careful Company");
    const page = await onboard(platform, browser, company);
    await page.goto("/settings/backups");
    await page.getByRole("button", { name: "Make a backup now" }).click();
    await rowOf(page, "Complete").first().getByRole("link").click();
    await page.getByLabel("Why do you want to go back?").fill("Just to try it");
    await page.getByRole("button", { name: "Ask the platform" }).click();
    await expect(section(page, "Requests to go back")).toBeVisible();

    await platform.goto("/platform/restores");
    await rowOf(platform, company).getByRole("button", { name: "Reject" }).click();
    const dialog = platform.getByRole("dialog");
    await dialog.getByLabel("Reason").fill("Call us first, please");
    await dialog.getByRole("button", { name: "Reject" }).click();
    await expect(rowOf(platform, company)).toContainText("Rejected");
    await page.reload();
    await expect(section(page, "Requests to go back")).toContainText("Call us first, please");
  });
});

test.describe("accounts", () => {
  test.use({ storageState: sessionFile("accounts") });

  test("cannot see or make backups", async ({ page, request }) => {
    await page.goto("/settings/backups");
    await expect(page.getByText("You do not have access to this page")).toBeVisible();
    expect((await request.get("/api/v1/backups")).status()).toBe(403);
  });
});

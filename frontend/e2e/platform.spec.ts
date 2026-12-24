import { type Browser, expect, type Page, test } from "@playwright/test";
import { newEmail, rowOf, signInElsewhere, unique } from "./helpers";
import { proof } from "./proof";
import { emailOf, sessionFile } from "./users";

type NewCompany = { plan?: string; paidUntil?: string; graceDays?: string; picture?: string };

/** Brings in a company through the console and signs its admin in on another device. */
async function onboard(page: Page, browser: Browser, company: string, options: NewCompany = {}) {
  const { plan, paidUntil, graceDays, picture } = options;
  const email = newEmail();
  await page.goto("/platform/companies/new");
  await page.getByLabel("Company name").fill(company);
  if (plan) await page.getByLabel("Plan").selectOption({ label: plan });
  if (paidUntil) await page.getByLabel("Paid until").fill(paidUntil);
  if (graceDays) await page.getByLabel("Grace days").fill(graceDays);
  await page.getByLabel("Name", { exact: true }).fill("Second Owner");
  await page.getByLabel("Email").fill(email);
  if (picture) await proof(page, picture);
  await page.getByRole("button", { name: "Save" }).click();
  const dialog = page.getByRole("dialog");
  const link = await dialog.getByLabel("Link").inputValue();
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(rowOf(page, company)).toBeVisible();
  return signInElsewhere(browser, email, link);
}

test.describe("platform super admin", () => {
  test.use({ storageState: sessionFile("platform") });

  test("brings in a trading company on a plan with room for one user", async ({ page, browser }) => {
    const [plan, company] = [unique("Trading"), unique("Second Company")];
    await page.goto("/platform/plans");
    await page.getByRole("button", { name: "Add plan" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Plan name").fill(plan);
    await dialog.getByLabel("User limit").fill("1");
    await dialog.getByLabel("Production").check();
    await proof(page, "platform/02-plan");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(rowOf(page, plan)).toContainText("Production");

    const picture = "platform/03-new-company";
    const owner = await onboard(page, browser, company, { plan, picture });
    await expect(rowOf(page, company)).toContainText("1 of 1");
    await proof(page, "platform/01-companies");

    // Their own company, empty, without production, and with room for one user only.
    await expect(owner.getByRole("banner")).toContainText(company);
    await owner.goto("/dealers");
    await expect(owner.getByText("Nothing to show yet")).toBeVisible();
    await owner.getByRole("button", { name: "Factory" }).click();
    await expect(owner.getByRole("link", { name: "Products" })).toBeVisible();
    await expect(owner.getByRole("link", { name: "Production" })).toHaveCount(0);
    await proof(owner, "platform/04-second-company-is-empty");
    await owner.goto("/users");
    await owner.getByRole("button", { name: "Add user" }).click();
    const theirDialog = owner.getByRole("dialog");
    await theirDialog.getByLabel("Name").fill("One Too Many");
    await theirDialog.getByLabel("Email").fill(newEmail());
    await theirDialog.getByLabel("Role").selectOption({ label: "Accounts" });
    await theirDialog.getByRole("button", { name: "Save" }).click();
    await expect(theirDialog.getByRole("alert")).toContainText("does not allow more active users");
    await proof(owner, "platform/05-user-limit");
  });

  test("looks at a company only with its permission, and can suspend it", async ({ browser }) => {
    // Looking at a company changes the session, so this test may not share one with the others.
    const page = await signInElsewhere(browser, emailOf("platform"));
    const company = unique("Helped Company");
    const owner = await onboard(page, browser, company);
    const dialog = page.getByRole("dialog");

    // Support cannot look before the company allows it.
    await rowOf(page, company).getByRole("link").click();
    await expect(page.getByText("This company has not allowed anyone")).toBeVisible();
    await owner.goto("/settings/support");
    await owner.getByLabel("What do you need help with?").fill("An invoice looks wrong");
    await owner.getByRole("button", { name: "Allow" }).click();
    await expect(rowOf(owner, "An invoice looks wrong")).toContainText("Open");
    await proof(owner, "platform/06-allow-support");
    await page.reload();
    await page.getByRole("button", { name: "Look at this company" }).click();
    await expect(page.getByText("You are looking at this company with its permission.")).toBeVisible();
    await page.goto("/dealers");
    await expect(page.getByRole("link", { name: "Add dealer" })).toHaveCount(0);
    await proof(page, "platform/07-support-only-looks");
    await page.getByRole("button", { name: "Leave" }).click();
    await expect(page).toHaveURL("/platform");
    await owner.goto("/audit-log?area=support");
    await expect(rowOf(owner, "Support looked at the company")).toBeVisible();

    await rowOf(page, company).getByRole("link").click();
    await page.getByRole("button", { name: "Suspend" }).click();
    await dialog.getByLabel("Reason").fill("Asked for by the owner");
    await dialog.getByRole("button", { name: "Suspend" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText("Everyone in this company can sign in again.")).toBeVisible();
    await proof(page, "platform/08-suspended");
    await owner.reload();
    await expect(owner).toHaveURL(/\/login/);

    await page.goto("/platform/activity");
    await expect(rowOf(page, company).first()).toContainText("Suspended the company");
    await proof(page, "platform/09-activity");
  });

  test("warns a company in its grace days and lets it only read after them", async ({ page, browser }) => {
    const company = unique("Late Company");
    const day = (offset: number) =>
      new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(
        Date.now() + offset * 86_400_000,
      );
    const owner = await onboard(page, browser, company, { paidUntil: day(-2), graceDays: "5" });
    await expect(rowOf(page, company)).toContainText("In grace days");
    await expect(owner.getByText("Please renew it.")).toBeVisible();
    await proof(owner, "platform/10-grace-days");

    await rowOf(page, company).getByRole("link").click();
    await page.getByLabel("Grace days").fill("1");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(rowOf(page, company)).toContainText("Read only");
    await owner.goto("/settings/lists");
    await expect(owner.getByText("You can still see and export everything")).toBeVisible();
    await owner.getByRole("button", { name: "Add entry" }).click();
    await owner.getByRole("dialog").getByLabel("Name").fill("Too late");
    await owner.getByRole("dialog").getByRole("button", { name: "Save" }).click();
    await expect(owner.getByRole("dialog").getByRole("alert")).toContainText("can only be read");
    await proof(owner, "platform/11-read-only");
  });

  test("has no way into business records", async ({ page, request }) => {
    for (const path of ["/", "/dealers", "/settings"]) {
      await page.goto(path);
      await expect(page).toHaveURL("/platform");
    }
    expect((await request.get("/api/v1/dealers")).status()).toBe(401);
  });
});

test.describe("company admin", () => {
  test.use({ storageState: sessionFile("admin") });
  test("cannot open the platform", async ({ page, request }) => {
    await page.goto("/platform");
    await expect(page).toHaveURL("/");
    expect((await request.get("/api/v1/platform/companies")).status()).toBe(401);
  });
});

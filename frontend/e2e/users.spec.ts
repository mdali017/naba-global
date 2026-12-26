import { randomUUID } from "node:crypto";
import { type Browser, expect, type Page } from "@playwright/test";
import { test } from "./helpers";
import { proof } from "./proof";
import { emailOf, sessionFile } from "./users";

const ownPassword = "my-own-password";
const unique = (name: string) => `${name} ${randomUUID().slice(0, 8)}`;

/** Adds a user through the screen and returns the link the admin would send. */
async function addUser(page: Page, name: string, role: string, picture?: string) {
  const email = `${randomUUID()}@example.test`;
  await page.goto("/users");
  await page.getByRole("button", { name: "Add user" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name").fill(name);
  await dialog.getByLabel("Email").fill(email);
  await dialog.getByLabel("Role").selectOption({ label: role });
  if (picture) await proof(page, picture);
  await dialog.getByRole("button", { name: "Save" }).click();

  await expect(dialog.getByText(`Password link for ${name}`)).toBeVisible();
  if (picture) await proof(page, "users/03-password-link");
  const link = await dialog.getByLabel("Link").inputValue();
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(dialog).toBeHidden();
  return { email, link };
}

/** What the new user does on their own device. */
async function choosePassword(browser: Browser, link: string, email: string, picture?: string) {
  const context = await browser.newContext({ storageState: undefined });
  const page = await context.newPage();
  await page.goto(link);
  await expect(page.getByLabel("Email")).toHaveValue(email);
  await page.getByLabel("New password").fill(ownPassword);
  if (picture) await proof(page, picture);
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("link", { name: "Sign in" }).click();
  await signIn(page, email, ownPassword);
  await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
  return page;
}

async function signIn(page: Page, email: string, secret: string) {
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(secret);
  await page.getByRole("button", { name: "Sign in" }).click();
}

const rowOf = (page: Page, name: string) => page.getByRole("row").filter({ hasText: name });

async function findUser(page: Page, name: string) {
  await page.goto(`/users?search=${encodeURIComponent(name)}`);
  await expect(rowOf(page, name)).toBeVisible();
  return rowOf(page, name);
}

test.describe("company admin", () => {
  test.use({ storageState: sessionFile("admin") });

  test("adds a user, who chooses a password, works, and is then locked out", async ({ page, browser }) => {
    const name = unique("Rahim");
    const { email, link } = await addUser(page, name, "Sales executive", "users/02-add-user");
    await expect(await findUser(page, name)).toContainText("No password yet");
    await proof(page, "users/04-no-password-yet");

    const theirs = await choosePassword(browser, link, email, "users/05-choose-password");
    await proof(theirs, "users/06-sales-user-signed-in");
    await theirs.goto("/users");
    await expect(theirs.getByText("You do not have access to this page")).toBeVisible();
    await proof(theirs, "users/07-no-access");

    await theirs.goto(link);
    await expect(theirs.getByText("This link has expired or was already used.")).toBeVisible();
    await proof(theirs, "users/08-link-works-once");

    const row = await findUser(page, name);
    await expect(row).toContainText("Active");
    await row.getByRole("button", { name: `Edit ${name}` }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Deactivate" }).click();
    await expect(page.getByRole("dialog")).toContainText(`Deactivate ${name}?`);
    await proof(page, "users/09-confirm-deactivate");
    await page.getByRole("dialog").getByRole("button", { name: "Deactivate" }).click();
    await expect(row).toContainText("Inactive");
    await proof(page, "users/10-inactive");

    await theirs.goto("/");
    await expect(theirs).toHaveURL("/login");
    await signIn(theirs, email, ownPassword);
    await expect(theirs.getByText("This account has no access right now.")).toBeVisible();
    await proof(theirs, "users/11-sign-in-refused");
  });

  test("gives a user another role, which changes their menu", async ({ page, browser }) => {
    const name = unique("Karim");
    const { email, link } = await addUser(page, name, "Sales executive");
    const theirs = await choosePassword(browser, link, email);
    const menu = theirs.getByRole("navigation", { name: "Main menu" });
    await expect(menu.getByRole("button", { name: "Finance" })).toHaveCount(0);
    await proof(theirs, "users/12-menu-before-role-change");

    const row = await findUser(page, name);
    await row.getByRole("button", { name: `Edit ${name}` }).click();
    await page.getByRole("dialog").getByLabel("Role").selectOption({ label: "Accounts" });
    await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
    await expect(row).toContainText("Accounts");

    await theirs.reload();
    await expect(menu.getByRole("button", { name: "Finance" })).toBeVisible();
    await proof(theirs, "users/13-menu-after-role-change");
  });

  test("keeps what was typed when the email is already in use", async ({ page }) => {
    await page.goto("/users");
    await page.getByRole("button", { name: "Add user" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Name").fill("Someone Else");
    await dialog.getByLabel("Email").fill(emailOf("sales"));
    await dialog.getByLabel("Role").selectOption({ label: "Accounts" });
    await dialog.getByRole("button", { name: "Save" }).click();

    await expect(dialog.getByRole("alert")).toHaveText("This email already has an account.");
    await proof(page, "users/14-email-in-use");
    await expect(dialog.getByLabel("Name")).toHaveValue("Someone Else");
  });

  test("cannot change their own role or lock themselves out", async ({ page }) => {
    await page.goto("/users?search=admin@example.test");
    await page.getByRole("button", { name: "Edit Test Admin" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByLabel("Role")).toBeDisabled();
    await expect(dialog.getByRole("button", { name: "Deactivate" })).toHaveCount(0);
    await proof(page, "users/15-own-account-protected");
  });

  test("search and filters survive a reload and can be cleared", async ({ page }) => {
    await addUser(page, unique("Long email"), "Factory and store manager");
    await expect(page.getByRole("row").nth(5)).toBeVisible();
    // A long email must not squeeze the button until its text breaks over two lines.
    for (const button of await page.getByRole("button", { name: /^Edit / }).all()) {
      expect((await button.boundingBox())?.height).toBe(40);
    }
    await proof(page, "users/01-list");
    await page.getByLabel("Search").fill("factory@example");
    await expect(page.getByRole("row")).toHaveCount(2);
    await proof(page, "users/16-search");
    await page.getByLabel("Status").selectOption({ label: "Inactive" });
    await expect(page.getByText("Nothing matches your search or filters.")).toBeVisible();
    await proof(page, "users/17-no-match");

    await page.reload();
    await expect(page.getByLabel("Search")).toHaveValue("factory@example");
    await expect(page.getByLabel("Status")).toHaveValue("inactive");

    await page.getByRole("button", { name: "Clear filters" }).click();
    await expect(page.getByLabel("Search")).toHaveValue("");
    await expect(page.getByRole("row").nth(2)).toBeVisible();
  });

  test("makes a role, gives it to someone, and can delete it only when unused", async ({ page }) => {
    const roleName = unique("Area manager");
    await page.goto("/users/roles");
    await page.getByRole("link", { name: "Add role" }).click();
    await expect(page.getByRole("button", { name: "Save" })).toBeDisabled();
    await page.getByLabel("Role name").fill(roleName);

    const orders = page.getByRole("group", { name: "Orders", exact: true });
    await orders.getByLabel("Approve", { exact: true }).check();
    await expect(orders.getByLabel("View")).toBeChecked();
    await proof(page, "roles/02-new-role");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page).toHaveURL("/users/roles");
    await expect(rowOf(page, roleName)).toContainText("Custom");
    await proof(page, "roles/01-list");

    const userName = unique("Selim");
    await addUser(page, userName, roleName);
    await page.goto("/users/roles");
    const remove = async () => {
      await page.getByRole("link", { name: `Permissions of ${roleName}` }).click();
      await expect(orders.getByLabel("Approve", { exact: true })).toBeChecked();
      await page.getByRole("button", { name: "Delete role" }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Delete role" }).click();
    };
    await remove();
    await expect(page.getByRole("alert").filter({ hasText: "still have this role" })).toBeVisible();
    await proof(page, "roles/03-in-use");

    const row = await findUser(page, userName);
    await row.getByRole("button", { name: `Edit ${userName}` }).click();
    await page.getByRole("dialog").getByLabel("Role").selectOption({ label: "Accounts" });
    await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
    await expect(row).toContainText("Accounts");

    await page.goto("/users/roles");
    await remove();
    await expect(page).toHaveURL("/users/roles");
    await expect(rowOf(page, "Accounts")).toBeVisible();
    await expect(rowOf(page, roleName)).toHaveCount(0);
    await proof(page, "roles/04-deleted");
  });

  test("sees the admin role but cannot change it", async ({ page }) => {
    await page.goto("/users/roles");
    await page.getByRole("link", { name: "Permissions of Company admin" }).click();
    await expect(page.getByText("The company admin always has every permission")).toBeVisible();
    await expect(page.getByRole("group", { name: "Profit" }).getByLabel("View")).toBeDisabled();
    await proof(page, "roles/05-admin-role-fixed");
    await expect(page.getByRole("button", { name: "Save" })).toHaveCount(0);
  });

  test("a user changes their own password", async ({ page, browser }) => {
    const { email, link } = await addUser(page, unique("Jamal"), "Factory and store manager");
    const theirs = await choosePassword(browser, link, email);
    await theirs.getByRole("button", { name: /Account menu/ }).click();
    await theirs.getByRole("button", { name: "Change password" }).click();

    const dialog = theirs.getByRole("dialog");
    await dialog.getByLabel("Current password").fill("not-my-password");
    await dialog.getByLabel("New password").fill("a-newer-password");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog.getByRole("alert")).toHaveText("Your current password is wrong.");
    await proof(theirs, "password/01-wrong-current-password");

    await dialog.getByLabel("Current password").fill(ownPassword);
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog.getByText("Your password is changed.")).toBeVisible();
    await proof(theirs, "password/02-changed");
    await dialog.getByRole("button", { name: "Done" }).click();
    await theirs.reload();
    await expect(theirs.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
  });
});

for (const role of ["accounts", "sales", "factory"] as const) {
  test.describe(role, () => {
    test.use({ storageState: sessionFile(role) });

    test("cannot open users or roles", async ({ page, request }) => {
      for (const path of ["/users", "/users/roles", "/users/roles/new"]) {
        await page.goto(path);
        await expect(page.getByText("You do not have access to this page")).toBeVisible();
      }
      expect((await request.get("/api/v1/users")).status()).toBe(403);
    });
  });
}

test("an incomplete password link explains what to do", async ({ page }) => {
  await page.goto("/set-password");
  await expect(page.getByText("This link is not complete.")).toBeVisible();
  await proof(page, "password/03-incomplete-link");
  await page.goto("/set-password#wrong");
  await expect(page.getByText("This link has expired or was already used.")).toBeVisible();
});

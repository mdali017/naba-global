import { randomUUID } from "node:crypto";
import { type Browser, expect, type Page } from "@playwright/test";
import { password } from "./users";

export const unique = (name: string) => `${name} ${randomUUID().slice(0, 8)}`;
export const newEmail = () => `${randomUUID()}@example.test`;
export const rowOf = (page: Page, name: string) => page.getByRole("row").filter({ hasText: name });

/** Signs in on a device of their own, with a new password when they come through a link. */
export async function signInElsewhere(browser: Browser, email: string, link?: string) {
  const page = await (await browser.newContext({ storageState: undefined })).newPage();
  const secret = link ? "my-own-password" : password;
  if (link) {
    await page.goto(link);
    await page.getByLabel("New password").fill(secret);
    await page.getByRole("button", { name: "Save" }).click();
    await page.getByRole("link", { name: "Sign in" }).click();
  } else {
    await page.goto("/login");
  }
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(secret);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Dashboard|Companies/);
  return page;
}

/** Adds a user through the screen and returns their password link. */
export async function addUser(page: Page, name: string, role: string, territories: string[] = []) {
  const email = newEmail();
  await page.goto("/users");
  await page.getByRole("button", { name: "Add user" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name").fill(name);
  await dialog.getByLabel("Email").fill(email);
  await dialog.getByLabel("Role").selectOption({ label: role });
  for (const territory of territories) await dialog.getByLabel(territory).check();
  await dialog.getByRole("button", { name: "Save" }).click();
  const link = await dialog.getByLabel("Link").inputValue();
  await dialog.getByRole("button", { name: "Done" }).click();
  return { email, link };
}

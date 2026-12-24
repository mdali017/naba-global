import { randomUUID } from "node:crypto";
import { type Browser, expect, type Page } from "@playwright/test";
import { baseURL } from "../playwright.config";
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

/** Saves something through the API, for what a test needs but does not look at. */
export async function save(page: Page, path: string, data: object = {}) {
  const headers = { Origin: baseURL };
  const response = await page.request.post(`/api/v1${path}`, { data, headers });
  expect(response.ok(), `${path}: ${await response.text()}`).toBe(true);
  return response.status() === 204 ? undefined : (await response.json()).data;
}

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date());

/** An item with a name of its own, and with opening stock when a quantity is given. */
export async function newItem(
  page: Page,
  type: "RAW_MATERIAL" | "PACKAGING" | "FINISHED_GOOD",
  name: string,
  stock?: { quantity: string; unitCost: string },
) {
  const units = (await (await page.request.get("/api/v1/masters/unit")).json()).data;
  const unitId = units.find((unit: { name: string }) => unit.name === "Piece").id;
  const sku = `T-${randomUUID().slice(0, 8)}`;
  const prices = { dealerPrice: "0", mrp: "0", minStock: "0" };
  const { id } = await save(page, "/products", { sku, name, type, unitId, ...prices });
  if (stock) {
    const adjustment = {
      id: randomUUID(),
      type: "OPENING",
      date: today(),
      reason: "Stock for a test",
      lines: [{ itemId: id, ...stock }],
    };
    await save(page, "/inventory/adjustments", adjustment);
    await save(page, `/inventory/adjustments/${adjustment.id}/submit`);
    await save(page, `/inventory/adjustments/${adjustment.id}/approve`);
  }
  return { id: id as string, unitId: unitId as string, label: `${name} (${sku})` };
}

/** An approved order of one item, ready for goods to arrive. */
export async function approvedOrder(
  page: Page,
  item: { id: string; unitId: string },
  { quantity, unitCost }: { quantity: string; unitCost: string },
) {
  const supplier = unique("Supplier");
  const { id: supplierId } = await save(page, "/suppliers", { name: supplier, paymentDays: 30 });
  const id = randomUUID();
  const lines = [{ itemId: item.id, unitId: item.unitId, quantity, unitCost }];
  await save(page, "/purchase-orders", { id, supplierId, date: today(), lines });
  await save(page, `/purchase-orders/${id}/submit`);
  await save(page, `/purchase-orders/${id}/approve`);
  return { id, supplier };
}

/** Presses a step of a document and confirms it, with a reason when one is asked for. */
export async function act(page: Page, name: string, reason?: string) {
  await page.getByRole("main").getByRole("button", { name, exact: true }).click();
  const dialog = page.getByRole("dialog");
  if (reason) await dialog.getByLabel("Reason").fill(reason);
  await dialog.getByRole("button", { name, exact: true }).click();
}

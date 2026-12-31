import { randomUUID } from "node:crypto";
import { test as base, type Browser, expect, type Page } from "@playwright/test";
import { baseURL } from "../playwright.config";
import { proof } from "./proof";
import { password } from "./users";

export const unique = (name: string) => `${name} ${randomUUID().slice(0, 8)}`;
export const newEmail = () => `${randomUUID()}@example.test`;
export const rowOf = (page: Page, name: string) => page.getByRole("row").filter({ hasText: name });

/** Closes the message about a saved change whenever it is in the way, like someone in a hurry. */
const closeMessages = (page: Page) =>
  page.addLocatorHandler(page.getByRole("alertdialog"), async (message) => {
    // It may have closed by itself in the meantime.
    await message.getByRole("button").click({ timeout: 1000 }).catch(() => {});
  });

/** The usual test. Messages about saved changes have tests of their own in navigation.spec.ts. */
export const test = base.extend({
  page: async ({ page }, run) => {
    await closeMessages(page);
    await run(page);
  },
});

/** Presses Save and waits until the API has taken it. */
export async function pressSave(page: Page) {
  const saved = page.waitForResponse((response) => response.request().method() !== "GET");
  await page.getByRole("button", { name: "Save" }).click();
  expect((await saved).ok()).toBe(true);
}

/** Signs in on a device of their own, with a new password when they come through a link. */
export async function signInElsewhere(browser: Browser, email: string, link?: string) {
  const page = await (await browser.newContext({ storageState: undefined })).newPage();
  await closeMessages(page);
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

type NewCompany = { plan?: string; paidUntil?: string; graceDays?: string; picture?: string };

/** Brings in a company through the console and signs its admin in on another device. */
export async function onboard(page: Page, browser: Browser, company: string, options: NewCompany = {}) {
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

/** Saves something through the API, for what a test needs but does not look at. */
export async function save(page: Page, path: string, data: object = {}) {
  const headers = { Origin: baseURL };
  const response = await page.request.post(`/api/v1${path}`, { data, headers });
  expect(response.ok(), `${path}: ${await response.text()}`).toBe(true);
  return response.status() === 204 ? undefined : (await response.json()).data;
}

export const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date());

/** An item with a name of its own, and with opening stock when a quantity is given. */
export async function newItem(
  page: Page,
  type: "RAW_MATERIAL" | "PACKAGING" | "FINISHED_GOOD",
  name: string,
  stock?: { quantity: string; unitCost: string },
  extra: { dealerPrice?: string; taxCode?: string } = {},
) {
  const units = (await (await page.request.get("/api/v1/masters/unit")).json()).data;
  const unitId = units.find((unit: { name: string }) => unit.name === "Piece").id;
  const sku = `T-${randomUUID().slice(0, 8)}`;
  const prices = { dealerPrice: "0", mrp: "0", minStock: "0", ...extra };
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
  return { id: id as string, name, unitId: unitId as string, label: `${name} (${sku})` };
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

/** A dealer with a name of its own. Buys on credit without a limit, unless told otherwise. */
export async function newDealer(page: Page, extra: object = {}) {
  const name = unique("Dealer");
  const { id, code } = await save(page, "/dealers", {
    name,
    creditMode: "UNLIMITED",
    creditLimit: "0",
    creditDays: 30,
    ...extra,
  });
  return { id: id as string, name, label: `${name} (${code})` };
}

type Sold = { item: { id: string; unitId: string }; quantity: string };

/** An approved sales order of one item. */
export async function salesOrder(page: Page, dealerId: string, { item, quantity }: Sold) {
  const id = randomUUID();
  const lines = [{ itemId: item.id, unitId: item.unitId, quantity }];
  await save(page, "/orders", { id, dealerId, date: today(), lines });
  await save(page, `/orders/${id}/submit`);
  await save(page, `/orders/${id}/approve`);
  return id;
}

/** Sells and delivers one item in one go, and returns the invoice. */
export async function sold(page: Page, dealerId: string, { item, quantity }: Sold) {
  const orderId = await salesOrder(page, dealerId, { item, quantity });
  const { lines } = (await (await page.request.get(`/api/v1/orders/${orderId}`)).json()).data;
  const id = randomUUID();
  const delivered = [{ orderLineId: lines[0].id, quantity }];
  await save(page, "/deliveries", { id, orderId, date: today(), lines: delivered });
  await save(page, `/deliveries/${id}/post`);
  const { invoice } = (await (await page.request.get(`/api/v1/deliveries/${id}`)).json()).data;
  return invoice as { id: string; number: string };
}

/** Presses a step of a document and confirms it, with a reason when one is asked for. */
export async function act(page: Page, name: string, reason?: string) {
  await page.getByRole("main").getByRole("button", { name, exact: true }).click();
  const dialog = page.getByRole("dialog");
  if (reason) await dialog.getByLabel("Reason").fill(reason);
  await dialog.getByRole("button", { name, exact: true }).click();
}

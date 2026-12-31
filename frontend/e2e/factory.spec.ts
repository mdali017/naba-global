import { expect, type Page } from "@playwright/test";
import { act, newItem, rowOf, test, unique } from "./helpers";
import { proof } from "./proof";
import { sessionFile } from "./users";

type Item = Awaited<ReturnType<typeof newItem>>;

async function fillProduction(page: Page, output: Item, quantity: string, used: [Item, string][]) {
  await page.goto("/production/new");
  await page.getByLabel("Product", { exact: true }).selectOption({ value: output.id });
  await page.getByLabel("Good quantity").fill(quantity);
  for (const [index, [item, amount]] of used.entries()) {
    if (index > 0) await page.getByRole("button", { name: "Add another item" }).click();
    const line = page.getByRole("group", { name: `Item ${index + 1}` });
    await line.getByLabel("Item", { exact: true }).selectOption({ value: item.id });
    await line.getByLabel("Used").fill(amount);
  }
}

test.describe("company admin", () => {
  test.use({ storageState: sessionFile("admin") });

  test("makes 10 units at 250 each from materials, buckets and labour", async ({ page }) => {
    const resin = await newItem(page, "RAW_MATERIAL", "Resin", { quantity: "100", unitCost: "20" });
    const bucket = await newItem(page, "PACKAGING", "Bucket", { quantity: "10", unitCost: "30" });
    const output = await newItem(page, "FINISHED_GOOD", "Coat");
    await fillProduction(page, output, "10", [
      [resin, "100"],
      [bucket, "10"],
    ]);
    await page.getByLabel("Labour").fill("200");
    await proof(page, "production/01-new");
    await page.getByRole("button", { name: "Save" }).click();
    await act(page, "Send for approval");
    await expect(page.getByText("Waiting for approval")).toBeVisible();
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(page.getByRole("heading", { name: "Estimated cost" })).toBeVisible();
    await expect(page.getByText("৳2,500.00")).toBeVisible();
    await proof(page, "production/02-estimate");
    await act(page, "Approve");
    await expect(page.getByText("Posted", { exact: true })).toBeVisible();
    await expect(page.getByText("৳250.00")).toBeVisible();
    await page.getByText("Cost per unit").scrollIntoViewIfNeeded();
    await proof(page, "production/03-posted");

    await page.goto(`/inventory/${output.id}`);
    await expect(page.getByText("10 Piece").first()).toBeVisible();
    await proof(page, "production/04-output-in-stock");
    await page.getByRole("table").getByRole("link").first().click();
    await act(page, "Reverse", "Wrong product");
    await expect(page.getByText("Reversed", { exact: true })).toBeVisible();
    await page.goto(`/inventory/${bucket.id}`);
    await expect(page.getByText("10 Piece").first()).toBeVisible();
    await expect(page.getByText("Reversed: Used in production")).toBeVisible();
    await proof(page, "production/05-reversed");
  });

  test("is blocked when 10 buckets are needed and 9 are there", async ({ page }) => {
    const resin = await newItem(page, "RAW_MATERIAL", "Resin", { quantity: "100", unitCost: "20" });
    const bucket = await newItem(page, "PACKAGING", "Bucket", { quantity: "9", unitCost: "30" });
    const output = await newItem(page, "FINISHED_GOOD", "Coat");
    await fillProduction(page, output, "10", [
      [resin, "100"],
      [bucket, "10"],
    ]);
    await page.getByRole("button", { name: "Save" }).click();
    await expect(rowOf(page, "Bucket")).toContainText("Not enough");
    await act(page, "Send for approval");
    await act(page, "Approve");
    const alert = page.getByRole("dialog").getByRole("alert");
    await expect(alert).toContainText(`not enough stock of ${bucket.label}. Available: 9.`);
    await proof(page, "production/06-not-enough-buckets");
    await page.goto(`/inventory/${resin.id}`);
    await expect(page.getByText("100 Piece").first()).toBeVisible();
  });

  test("counts stock: the store enters it, an admin approves the difference", async ({ page, browser }) => {
    const item = await newItem(page, "PACKAGING", "Lid", { quantity: "20", unitCost: "5" });
    const context = await browser.newContext({ storageState: sessionFile("factory") });
    const store = await context.newPage();
    const reason = unique("Count");
    await store.goto("/inventory/adjustments/new");
    await expect(store.getByLabel("Kind").getByRole("option")).toHaveCount(2);
    await store.getByLabel("Reason").fill(reason);
    await store.getByLabel("Item", { exact: true }).selectOption({ value: item.id });
    await store.getByLabel("Counted (Piece)").fill("17");
    await proof(store, "inventory/03-count");
    await store.getByRole("button", { name: "Save" }).click();
    await act(store, "Send for approval");
    await expect(store.getByText("Waiting for approval")).toBeVisible();
    await expect(store.getByRole("button", { name: "Approve" })).toHaveCount(0);
    await context.close();

    await page.goto(`/inventory/adjustments?search=${encodeURIComponent(reason)}`);
    await rowOf(page, reason).getByRole("link").click();
    await expect(rowOf(page, "Lid")).toContainText("-3");
    await act(page, "Approve");
    await expect(page.getByText("-৳15.00").first()).toBeVisible();
    await proof(page, "inventory/04-difference");
    await page.goto(`/inventory/${item.id}`);
    await expect(page.getByText("17 Piece").first()).toBeVisible();
    await proof(page, "inventory/02-stock-card");
  });

  test("shows what runs low, and exports the list", async ({ page }) => {
    const newProd = await newItem(page, "FINISHED_GOOD", "Quick Stock Paint");
    await page.goto(`/inventory?search=${encodeURIComponent(newProd.name)}`);
    const card = page.getByRole("listitem").filter({ hasText: newProd.name });
    await expect(card).toContainText("Out of stock");
    await card.getByRole("button", { name: "Edit" }).click();
    const modal = page.getByRole("dialog", { name: /^Update stock:/ });
    await modal.getByLabel(/^Quantity/).fill("15");
    await expect(modal.getByText("+15")).toBeVisible();
    await modal.getByRole("button", { name: "Save" }).click();
    await expect(modal).toBeHidden();
    await expect(card).toContainText("15 Piece");
    await expect(card).toContainText("In stock");

    await page.getByRole("button", { name: "Table", exact: true }).click();
    await expect(rowOf(page, newProd.name)).toContainText("15 Piece");

    await page.goto("/inventory?search=SMP");
    await page.getByRole("button", { name: "Table", exact: true }).click();
    await expect(rowOf(page, "SMP-RC-5L")).toBeVisible();
    // Only Ready products appear on Inventory; trading/packaging/raw materials stay out.
    await expect(rowOf(page, "SMP-BKT-5L")).toHaveCount(0);
    await expect(rowOf(page, "SMP-TG-20")).toHaveCount(0);
    await proof(page, "inventory/01-list");
    await page.getByLabel("Stock level").selectOption({ label: "Below minimum" });
    await expect(rowOf(page, "SMP-RC-5L")).toHaveCount(0);
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export" }).click();
    expect((await download).suggestedFilename()).toBe("inventory.xlsx");
    await page.goto("/purchase-orders");
    const orders = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export" }).click();
    expect((await orders).suggestedFilename()).toBe("purchase-orders.xlsx");
  });

  test("the audit log says in words what happened", async ({ page }) => {
    await newItem(page, "RAW_MATERIAL", "Audited", { quantity: "1", unitCost: "1" });
    await page.goto("/audit-log?area=stockAdjustment");
    await expect(rowOf(page, "Approved: stock adjustment").first()).toContainText("ADJ-");
  });
});

test.describe("factory", () => {
  test.use({ storageState: sessionFile("factory") });

  test("enters a production without seeing or setting costs", async ({ page, browser }) => {
    const admin = await (await browser.newContext({ storageState: sessionFile("admin") })).newPage();
    const resin = await newItem(admin, "RAW_MATERIAL", "Resin", { quantity: "5", unitCost: "777" });
    const output = await newItem(admin, "FINISHED_GOOD", "Coat");
    await fillProduction(page, output, "1", [[resin, "5"]]);
    await expect(page.getByLabel("Labour")).toHaveCount(0);
    await page.getByRole("button", { name: "Save" }).click();
    await act(page, "Send for approval");
    await expect(page.getByText("Waiting for approval")).toBeVisible();
    await expect(page.getByRole("button", { name: "Approve" })).toHaveCount(0);
    await expect(page.getByText("৳")).toHaveCount(0);
    await proof(page, "production/07-factory-sees-no-cost");

    await admin.goto(page.url());
    await admin.getByRole("button", { name: "Enter costs" }).click();
    await admin.getByRole("dialog").getByLabel("Labour").fill("100");
    await admin.getByRole("dialog").getByRole("button", { name: "Save" }).click();
    await expect(admin.getByText("৳3,985.00").first()).toBeVisible();
    await admin.context().close();
  });
});

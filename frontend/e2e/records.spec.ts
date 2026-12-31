import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, type Page } from "@playwright/test";
import { addUser, rowOf, signInElsewhere, test, unique } from "./helpers";
import { proof } from "./proof";
import { sessionFile } from "./users";

const newSku = () => `T-${randomUUID().slice(0, 8)}`;

async function fillProduct(page: Page, sku: string, name: string) {
  await page.goto("/products/new");
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByText("More details", { exact: true }).click();
  await page.getByLabel("SKU").fill(sku);
  await page.getByLabel("Unit", { exact: true }).selectOption({ label: "Bucket" });
}

test.describe("company admin", () => {
  test.use({ storageState: sessionFile("admin") });

  test("adds a product with its own prices and units, and the price history follows", async ({ page }) => {
    const [sku, name] = [newSku(), unique("Wall coat")];
    await fillProduct(page, sku, name);
    await page.getByLabel("Manufacturing / Product cost", { exact: true }).fill("850.50");
    await page.getByLabel("Dealer price", { exact: true }).fill("১,২০০.৫০");
    await page.getByLabel("Price on Wholesale").fill("1100");
    await page.getByRole("button", { name: "Add unit" }).click();
    await page.getByLabel("Other unit", { exact: true }).selectOption({ label: "Piece" });
    await page.getByLabel("Main units in one").fill("0.25");
    await proof(page, "products/02-new");
    await page.getByRole("button", { name: "Save" }).click();

    await expect(page).toHaveURL("/products");
    await page.getByLabel("Search").fill(sku);
    await expect(page.getByRole("row")).toHaveCount(2);
    await expect(rowOf(page, name)).toContainText("৳1,200.50");
    await rowOf(page, name).getByRole("button", { name: `Edit ${name}` }).click();
    const editDialog = page.getByRole("dialog", { name });
    await expect(editDialog.getByLabel("Price on Wholesale")).toHaveValue("1100.00");
    await expect(editDialog.getByLabel("Main units in one")).toHaveValue("0.25");

    await editDialog.getByLabel("Dealer price", { exact: true }).fill("1300");
    const saved = page.waitForResponse(
      (res) => res.url().includes("/api/v1/products/") && res.request().method() === "PATCH",
    );
    await editDialog.getByRole("button", { name: "Save" }).click();
    const productId = (await saved).url().split("/").at(-1);
    await expect(editDialog).toBeHidden();
    // Stays on the list with the search still applied and updated price visible.
    await expect(page).toHaveURL(`/products?search=${sku}`);
    await expect(rowOf(page, name)).toContainText("৳1,300.00");

    await page.goto(`/products/${productId}`);
    const history = page.getByRole("table", { name: "Price history" });
    await expect(history).toContainText("৳1,300.00");
    await expect(history).toContainText("৳1,200.50");
    await history.scrollIntoViewIfNeeded();
    await proof(page, "products/04-price-history");
  });

  test("cannot use a SKU twice, and what was typed stays", async ({ page }) => {
    await fillProduct(page, "smp-rc-5l", "Copy of the sample");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "already in use" })).toBeVisible();
    await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Copy of the sample");
    await page.getByRole("alert").filter({ hasText: "already in use" }).scrollIntoViewIfNeeded();
    await proof(page, "products/03-sku-in-use");
  });

  test("adds a finished product with just name and prices using auto SKU and default unit", async ({ page }) => {
    const name = unique("Naba Quick Coat");
    await page.goto("/products/new");
    await page.getByLabel("Name", { exact: true }).fill(name);
    await page.getByLabel("Dealer price", { exact: true }).fill("950");
    await page.getByRole("button", { name: "Save" }).click();

    await expect(page).toHaveURL("/products");
    await page.getByLabel("Search").fill(name);
    const expectedSku = name.toUpperCase().replace(/[^A-Z0-9]+/g, "-");
    await expect(rowOf(page, name)).toContainText(expectedSku);
    await expect(rowOf(page, name)).toContainText("Ready product");
    await expect(rowOf(page, name)).toContainText("৳950.00");

    // On the top-level Products tab, Type/Category/Brand filters are hidden and Clear filters keeps Ready products.
    await page.goto("/products?type=FINISHED_GOOD");
    await expect(page.getByLabel("Type", { exact: true })).toHaveCount(0);
    await expect(page.getByLabel("Category", { exact: true })).toHaveCount(0);
    await expect(page.getByLabel("Brand", { exact: true })).toHaveCount(0);
    await page.getByLabel("Search").fill(name);
    await expect(rowOf(page, name)).toBeVisible();

    // View opens in a modal without leaving the list page; Delete removes the unused product.
    await rowOf(page, name).getByRole("button", { name: `View ${name}` }).click();
    const viewDialog = page.getByRole("dialog", { name });
    await expect(viewDialog).toContainText(expectedSku);
    await expect(viewDialog).toContainText("৳950.00");
    await expect(page).toHaveURL(/\/products\?.*type=FINISHED_GOOD/);
    await viewDialog.getByRole("button", { name: "Close" }).first().click();
    await expect(viewDialog).toBeHidden();

    await rowOf(page, name).getByRole("button", { name: `Delete ${name}` }).click();
    const deleteDialog = page.getByRole("dialog", { name: `Delete ${name}?` });
    await deleteDialog.getByRole("button", { name: "Delete" }).click();
    await expect(deleteDialog).toBeHidden();
    await expect(rowOf(page, name)).toHaveCount(0);

    await page.getByLabel("Search").fill("NoSuchProductXYZ");
    await page.getByRole("button", { name: "Clear filters" }).click();
    await expect(page).toHaveURL(/type=FINISHED_GOOD/);
    await expect(page.getByLabel("Type", { exact: true })).toHaveCount(0);
  });

  test("imports products from the template, and nothing twice", async ({ page }) => {
    await page.goto("/products");
    await proof(page, "products/01-list");
    await page.getByRole("button", { name: "Import" }).click();
    const dialog = page.getByRole("dialog");
    const download = page.waitForEvent("download");
    await dialog.getByRole("button", { name: "Download template" }).click();
    const file = await (await download).path();

    const choose = () =>
      dialog
        .getByLabel("Choose file")
        .and(page.locator("input"))
        .setInputFiles({
          name: "products.xlsx",
          mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          buffer: readFileSync(file),
        });
    await choose();
    await expect(dialog.getByText("1 new")).toBeVisible();
    await proof(page, "products/05-import-check");
    await dialog.getByRole("button", { name: "Import 1" }).click();
    await expect(dialog.getByText("1 added")).toBeVisible();
    await dialog.getByRole("button", { name: "Done" }).click();
    // Other tests add products too, so it may be on another page of the list.
    await page.getByLabel("Search").fill("WP-001-5L");
    await expect(rowOf(page, "WP-001-5L")).toBeVisible();

    await page.getByRole("button", { name: "Import" }).click();
    await choose();
    await expect(dialog.getByText("1 already there")).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Import 0" })).toBeDisabled();
    await proof(page, "products/06-import-again");

    await dialog
      .getByLabel("Choose file")
      .and(page.locator("input"))
      .setInputFiles({ name: "x.xlsx", mimeType: "", buffer: Buffer.from("not excel") });
    await expect(dialog.getByRole("alert")).toContainText("This file cannot be read.");
  });

  test("exports a list to Excel", async ({ page }) => {
    await page.goto("/dealers?search=Sample");
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export" }).click();
    expect((await download).suggestedFilename()).toBe("dealers.xlsx");
  });

  test("adds a dealer with an opening due and corrects it with a reason", async ({ page }) => {
    const name = unique("Dealer");
    await page.goto("/dealers/new");
    await page.getByLabel("Business name").fill(name);
    await page.getByLabel("Division").selectOption({ label: "Dhaka" });
    await page.getByLabel("District").selectOption({ label: "Gazipur" });
    await page.getByText("More details", { exact: true }).click();
    await page.getByLabel("Credit limit").fill("100000");
    await page.getByLabel("Amount").fill("10000");
    await proof(page, "dealers/02-new");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page).toHaveURL("/dealers");
    await expect(rowOf(page, name)).toContainText("৳10,000.00");
    await expect(rowOf(page, name)).toContainText("Dealer owes us");
    await proof(page, "dealers/01-list");

    await rowOf(page, name).getByRole("button", { name: `View ${name}` }).click();
    const viewDialog = page.getByRole("dialog", { name });
    await viewDialog.getByRole("link", { name: "Open" }).click();
    await page.getByRole("button", { name: "Correct opening balance" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Kind").selectOption({ label: "Dealer paid in advance" });
    await dialog.getByLabel("Amount").fill("2500");
    await dialog.getByLabel("Reason").fill("It was an advance");
    await proof(page, "dealers/03-correct-opening");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText("Dealer paid in advance").first()).toBeVisible();
    await expect(page.getByText("৳2,500.00").first()).toBeVisible();
    await proof(page, "dealers/04-corrected");

    await page.getByRole("button", { name: "Delete" }).click();
    await dialog.getByRole("button", { name: "Delete" }).click();
    await expect(dialog.getByRole("alert")).toContainText("used elsewhere");
  });

  test("gives a sales executive a territory, who then sees only those dealers and no costs", async ({
    page,
    browser,
  }) => {
    const { email, link } = await addUser(page, unique("Sales"), "Sales executive", ["North"]);
    const theirs = await signInElsewhere(browser, email, link);
    await theirs.goto("/dealers");
    await expect(rowOf(theirs, "Sample Traders")).toBeVisible();
    await expect(rowOf(theirs, "Example Hardware")).toHaveCount(0);
    await expect(theirs.getByRole("link", { name: "New dealer" })).toHaveCount(0);
    await proof(theirs, "dealers/05-sales-sees-own");

    await theirs.goto("/products");
    await expect(rowOf(theirs, "SMP-RC-5L")).toBeVisible();
    await expect(rowOf(theirs, "Sample Resin")).toHaveCount(0);
    await expect(rowOf(theirs, "SMP-RC-5L").getByRole("link")).toHaveCount(0);
    await expect(rowOf(theirs, "SMP-RC-5L").getByRole("button", { name: /Edit / })).toHaveCount(0);
    await expect(rowOf(theirs, "SMP-RC-5L").getByRole("button", { name: /Delete / })).toHaveCount(0);
    await rowOf(theirs, "SMP-RC-5L").getByRole("button", { name: /View / }).click();
    const viewDialog = theirs.getByRole("dialog");
    await expect(viewDialog).toContainText("Dealer price");
    await expect(viewDialog).not.toContainText("Manufacturing / Product cost");
    await expect(viewDialog.getByRole("button", { name: "Edit" })).toHaveCount(0);
    await proof(theirs, "products/07-sales-sees-no-cost");
  });

  test("adds a supplier with what we owe", async ({ page }) => {
    const name = unique("Supplier");
    await page.goto("/suppliers/new");
    await page.getByLabel("Name", { exact: true }).fill(name);
    await page.getByLabel("Days to pay").fill("30");
    await page.getByLabel("Amount").fill("45000");
    await proof(page, "suppliers/02-new");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(rowOf(page, name)).toContainText("৳45,000.00");
    await expect(rowOf(page, name)).toContainText("We owe them");
    await proof(page, "suppliers/01-list");
  });

  test("an employee who leaves loses their account at once", async ({ page, browser }) => {
    const name = unique("Leaving");
    const { email, link } = await addUser(page, name, "Factory and store manager");
    const theirs = await signInElsewhere(browser, email, link);

    await page.goto("/employees/new");
    await page.getByLabel("Name", { exact: true }).fill(name);
    await page.getByLabel("Joining date").fill("2025-01-15");
    await page.getByLabel("Account for signing in").selectOption({ label: `${name} (${email})` });
    await proof(page, "employees/02-new");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(rowOf(page, name)).toContainText("15 Jan 2025");
    await proof(page, "employees/01-list");

    await rowOf(page, name).getByRole("button", { name: `Edit ${name}` }).click();
    const editDialog = page.getByRole("dialog", { name });
    await editDialog.getByLabel("Active").uncheck();
    await proof(page, "employees/03-leaves");
    await editDialog.getByRole("button", { name: "Save" }).click();
    await expect(editDialog).toBeHidden();
    await expect(rowOf(page, name)).toContainText("Inactive");
    await theirs.reload();
    await expect(theirs).toHaveURL(/\/login/);
  });
});

test.describe("sales", () => {
  test.use({ storageState: sessionFile("sales") });
  test("cannot open what is not theirs", async ({ page, request }) => {
    for (const path of ["/suppliers", "/employees", "/products/new", "/dealers/new"]) {
      await page.goto(path);
      await expect(page.getByText("You do not have access to this page")).toBeVisible();
    }
    expect((await request.get("/api/v1/employees")).status()).toBe(403);
    expect((await request.get("/api/v1/products/export")).status()).toBe(403);
  });
});

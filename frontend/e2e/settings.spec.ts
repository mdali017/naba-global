import { expect, test } from "@playwright/test";
import { rowOf, unique } from "./helpers";
import { proof } from "./proof";
import { sessionFile } from "./users";

const picture = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

test.describe("company admin", () => {
  test.use({ storageState: sessionFile("admin") });

  test("fills in the company details, and the audit log shows what changed", async ({ page }) => {
    const address = unique("12 Sample Road, Dhaka");
    await page.goto("/settings");
    await page.getByLabel("Address").fill(address);
    await page.getByLabel("BIN (VAT registration)").fill("000000000-0000");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Saved.")).toBeVisible();
    await proof(page, "settings/01-company");
    await page.reload();
    await expect(page.getByLabel("Address")).toHaveValue(address);

    await page.goto("/audit-log?area=settings");
    const row = rowOf(page, "Edited the company details").first();
    await expect(row).toContainText("Test Admin");
    await proof(page, "audit/01-list");
    await row.getByRole("button", { name: "Details" }).click();
    await expect(page.getByRole("dialog")).toContainText(address);
    await proof(page, "audit/02-details");
  });

  test("puts a logo in the top bar and refuses other files", async ({ page }) => {
    await page.goto("/settings");
    const choose = page.getByLabel("Choose a picture");
    await choose.setInputFiles({ name: "x.png", mimeType: "image/png", buffer: Buffer.from("text") });
    await expect(page.getByRole("alert").filter({ hasText: "cannot be used" })).toBeVisible();
    await proof(page, "settings/02-wrong-file");

    await choose.setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: picture });
    await expect(page.getByRole("img", { name: "Logo" })).toBeVisible();
    await expect(page.getByRole("banner").locator("img")).toHaveCount(1);
    await page.getByRole("button", { name: "Remove" }).click();
    await expect(page.getByRole("banner").locator("img")).toHaveCount(0);
  });

  test("changes the numbering of a document, but not backwards", async ({ page }) => {
    await page.goto("/settings/numbering");
    await rowOf(page, "Credit note").getByRole("button").click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Prefix").fill("NG-CN-");
    await dialog.getByLabel("Next number").fill("250");
    await expect(dialog).toContainText("NG-CN-00250");
    await proof(page, "settings/03-numbering");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(rowOf(page, "Credit note")).toContainText("NG-CN-00250");

    await rowOf(page, "Credit note").getByRole("button").click();
    await dialog.getByLabel("Next number").fill("10");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel("Next number")).toHaveJSProperty("validity.valid", false);
  });

  test("keeps the lists: adds, refuses a double name, switches off and deletes", async ({ page }) => {
    const name = unique("Shade");
    await page.goto("/settings/lists?list=shade");
    const add = async () => {
      await page.getByRole("button", { name: "Add entry" }).click();
      await page.getByRole("dialog").getByLabel("Name").fill(name);
      await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
    };
    await add();
    await expect(rowOf(page, name)).toContainText("Active");
    await add();
    await expect(page.getByRole("alert").filter({ hasText: "already in use" })).toBeVisible();
    await proof(page, "settings/04-double-name");
    await page.keyboard.press("Escape");

    await rowOf(page, name).getByRole("button").click();
    await page.getByRole("dialog").getByLabel("Offer in forms").uncheck();
    await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
    await expect(rowOf(page, name)).toContainText("Inactive");
    await proof(page, "settings/05-lists");
    await rowOf(page, name).getByRole("button").click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
    await expect(rowOf(page, name)).toHaveCount(0);

    await page.goto("/settings/lists?list=unit&search=Bucket");
    await rowOf(page, "Bucket").getByRole("button").click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "used elsewhere" })).toBeVisible();
  });
});

for (const role of ["accounts", "sales", "factory"] as const) {
  test.describe(role, () => {
    test.use({ storageState: sessionFile(role) });
    test("cannot open settings or the audit log", async ({ page, request }) => {
      for (const path of ["/settings", "/settings/support", "/audit-log"]) {
        await page.goto(path);
        await expect(page.getByText("You do not have access to this page")).toBeVisible();
      }
      expect((await request.get("/api/v1/audit-log")).status()).toBe(403);
    });
  });
}

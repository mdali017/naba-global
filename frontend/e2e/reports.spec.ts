import { expect, test } from "@playwright/test";
import { newDealer, newItem, rowOf, save, sold, today, unique } from "./helpers";
import { proof } from "./proof";
import { sessionFile } from "./users";

test.describe("company admin", () => {
  test.use({ storageState: sessionFile("admin"), viewport: { width: 1440, height: 900 } });

  test("follows sales from the dealer to the invoice, and takes them along", async ({ page }) => {
    const item = await newItem(
      page,
      "FINISHED_GOOD",
      unique("Roof Coat"),
      { quantity: "100", unitCost: "60" },
      { dealerPrice: "100" },
    );
    const dealer = await newDealer(page);
    const invoice = await sold(page, dealer.id, { item, quantity: "100" });

    await page.goto("/reports");
    await expect(page.getByRole("heading", { name: "Accounts", exact: true })).toBeVisible();
    await proof(page, "reports/01-all-reports");
    await page.getByRole("link", { name: "Sales", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Sales" })).toBeVisible();
    await page.getByLabel("Group by").selectOption({ label: "Dealer" });
    await page.getByRole("searchbox").fill(dealer.name);
    const row = rowOf(page, dealer.name);
    await expect(row).toContainText("৳10,000.00");
    await expect(row).toContainText("৳6,000.00");
    await expect(row).toContainText("৳4,000.00");
    // The sums below are those of what was searched for.
    await expect(rowOf(page, "Total").last()).toContainText("৳4,000.00");
    await proof(page, "reports/02-sales-by-dealer");

    const excel = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export" }).click();
    expect((await excel).suggestedFilename()).toBe("sales.xlsx");
    await page.getByRole("button", { name: "Print" }).click();
    const paper = page.waitForResponse((response) => response.url().includes("/reports/sales/pdf"));
    await page.getByRole("dialog").getByRole("button", { name: "বাংলা" }).click();
    expect((await paper).headers()["content-type"]).toBe("application/pdf");
    await expect(page.getByRole("dialog")).toBeHidden();

    await row.getByRole("link").click();
    await expect(page.getByRole("heading", { level: 1, name: "Invoices" })).toBeVisible();
    await expect(page.getByRole("combobox", { name: "Dealer" })).toHaveValue(dealer.id);
    await proof(page, "reports/03-invoices-of-a-dealer");
    await page.getByRole("link", { name: invoice.number }).click();
    await expect(page).toHaveURL(`/invoices/${invoice.id}`);
  });

  test("sees profit and loss, and the journals behind a line", async ({ page }) => {
    const chart = (await (await page.request.get("/api/v1/accounts/chart")).json()).data;
    const idOf = (key: string) =>
      chart.find((row: { systemKey: string | null }) => row.systemKey === key).id;
    const id = crypto.randomUUID();
    const title = unique("Office rent");
    await save(page, "/accounts/entries", {
      id,
      type: "EXPENSE",
      date: today(),
      title,
      amount: "1000",
      accountId: idOf("cash"),
      otherAccountId: idOf("otherExpenses"),
    });
    await save(page, `/accounts/entries/${id}/approve`);

    await page.goto("/reports/profit-loss");
    for (const line of ["Net sales", "Gross profit", "Operating profit", "Net profit"]) {
      await expect(rowOf(page, line)).toBeVisible();
    }
    await proof(page, "reports/04-profit-and-loss");
    await page.getByRole("link", { name: "Other expenses" }).click();
    await expect(page).toHaveURL(/\/accounts\/journals\?/);
    await expect(rowOf(page, title)).toBeVisible();

    await page.goto("/reports/trial-balance");
    await expect(rowOf(page, "Total")).toBeVisible();
    await proof(page, "reports/05-trial-balance");
  });

  test("keeps the choices in the address, and clears them", async ({ page }) => {
    await page.goto("/reports/stock?itemType=RAW_MATERIAL");
    await expect(page.getByLabel("Type", { exact: true })).toHaveValue("RAW_MATERIAL");
    await expect(rowOf(page, "Sample Resin")).toBeVisible();
    await expect(rowOf(page, "Sample Roof Coat")).toHaveCount(0);
    await proof(page, "reports/06-stock");
    await page.getByRole("searchbox").fill("no such product");
    await page.getByRole("button", { name: "Clear filters" }).click();
    await expect(rowOf(page, "Sample Roof Coat").first()).toBeVisible();
    await page.goto("/reports/no-such-report");
    await expect(page.getByText("This was not found")).toBeVisible();
  });
});

test.describe("in Bangla", () => {
  test.use({ storageState: sessionFile("accounts") });

  test("accounts reads the same report", async ({ page, baseURL }) => {
    await page.context().addCookies([{ name: "naba_locale", value: "bn", url: baseURL! }]);
    await page.goto("/reports/dues");
    await expect(page.getByRole("heading", { level: 1, name: "বয়স অনুযায়ী বকেয়া" })).toBeVisible();
    await expect(rowOf(page, "Sample Traders")).toContainText("৳");
    await proof(page, "reports/07-dues-in-bangla");
  });
});

for (const role of ["sales", "factory"] as const) {
  test.describe(role, () => {
    test.use({ storageState: sessionFile(role) });

    test("has no reports", async ({ page, request }) => {
      await page.goto("/reports/profit-loss");
      await expect(page.getByText("You do not have access to this page")).toBeVisible();
      expect((await request.get("/api/v1/reports/profit-loss")).status()).toBe(403);
    });
  });
}

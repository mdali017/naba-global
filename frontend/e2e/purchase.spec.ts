import { expect } from "@playwright/test";
import { act, approvedOrder, newItem, rowOf, save, test, unique } from "./helpers";
import { proof } from "./proof";
import { sessionFile } from "./users";

const picture = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

test.describe("company admin", () => {
  test.use({ storageState: sessionFile("admin") });

  test("orders 100, receives 60 and 40, and the bill adds nothing to stock", async ({ page }) => {
    const item = await newItem(page, "RAW_MATERIAL", "Resin");
    const supplier = unique("Supplier");
    const { code } = await save(page, "/suppliers", { name: supplier, paymentDays: 30 });

    await page.goto("/purchase-orders/new");
    await page.getByLabel("Supplier").selectOption({ label: `${supplier} (${code})` });
    const line = page.getByRole("main");
    await line.getByLabel("Item", { exact: true }).selectOption({ value: item.id });
    await line.getByLabel("Quantity").fill("100");
    await line.getByLabel("Unit price").fill("২০");
    await line.getByLabel("VAT %").fill("15");
    await expect(line.getByText("৳2,300.00").first()).toBeVisible();
    await proof(page, "purchase/01-new-order");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Draft", { exact: true })).toBeVisible();
    await act(page, "Send for approval");
    await expect(page.getByText("Waiting for approval")).toBeVisible();
    await proof(page, "purchase/02-waits-for-approval");
    await act(page, "Approve");
    await expect(page.getByText("Approved", { exact: true })).toBeVisible();
    const order = page.url();

    const receive = async (quantity: string) => {
      await page.goto(order);
      await page.getByRole("link", { name: "Receive goods" }).click();
      await page.getByLabel("Accepted").fill(quantity);
      if (quantity === "60") await proof(page, "purchase/03-receive");
      await page.getByRole("button", { name: "Save" }).click();
      await act(page, "Confirm receipt");
      await expect(page.getByText("Posted", { exact: true })).toBeVisible();
    };
    await receive("60");
    await page.goto(order);
    await expect(page.getByText("Partly received")).toBeVisible();
    await proof(page, "purchase/04-partly-received");
    await receive("40");

    await page.getByRole("link", { name: "Enter bill" }).click();
    const receipts = page.getByRole("group", { name: "Which receipts does it cover?" });
    await expect(receipts.getByRole("checkbox")).toHaveCount(2);
    for (const box of await receipts.getByRole("checkbox").all()) await box.check();
    await expect(page.getByLabel("Amount without VAT")).toHaveValue("2000.00");
    await page.getByLabel("Invoice number").fill("INV-1");
    await page.getByLabel("VAT", { exact: true }).fill("300");
    await proof(page, "purchase/05-new-bill");
    await page.getByRole("button", { name: "Save" }).click();
    await act(page, "Post");
    await expect(page.getByText("Posted", { exact: true })).toBeVisible();
    await proof(page, "purchase/06-bill");

    await page.goto(`/inventory/${item.id}`);
    await expect(page.getByText("100 Piece").first()).toBeVisible();
    const card = page.getByRole("table", { name: "Stock card" });
    await expect(card.getByRole("row")).toHaveCount(3);
    await proof(page, "purchase/07-stock-is-100");
  });

  test("prints an approved order in both languages", async ({ page }) => {
    const item = await newItem(page, "RAW_MATERIAL", "Hardener");
    const { id } = await approvedOrder(page, item, { quantity: "10", unitCost: "12.5" });
    await page.goto(`/purchase-orders/${id}`);
    for (const [button, language] of [["বাংলা", "bn"], ["English", "en"]] as const) {
      await page.getByRole("main").getByRole("button", { name: "Print" }).click();
      const dialog = page.getByRole("dialog");
      if (language === "bn") await proof(page, "purchase/16-print-order");
      const answer = page.waitForResponse((response) => response.url().includes("/pdf?"));
      await dialog.getByRole("button", { name: button }).click();
      const pdf = await answer;
      expect(pdf.url()).toContain(`/purchase-orders/${id}/pdf?language=${language}`);
      expect(pdf.headers()["content-type"]).toBe("application/pdf");
      await expect(dialog).toBeHidden();
    }
  });

  test("pays most of a bill, and the rest stays open", async ({ page }) => {
    const item = await newItem(page, "RAW_MATERIAL", "Solvent");
    const { id } = await approvedOrder(page, item, { quantity: "100", unitCost: "23" });
    await page.goto(`/goods-receipts/new?order=${id}`);
    await page.getByRole("button", { name: "Save" }).click();
    await act(page, "Confirm receipt");
    await page.getByRole("link", { name: "Enter bill" }).click();
    await page.getByLabel("Invoice number").fill("P-1");
    await page.getByRole("button", { name: "Save" }).click();
    await act(page, "Post");
    await expect(page.getByText("Posted", { exact: true })).toBeVisible();
    const bill = page.url();

    await page.getByRole("link", { name: "Pay", exact: true }).click();
    await expect(page.getByLabel("Amount")).toHaveValue("2300.00");
    await page.getByLabel("Amount").fill("2000");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("For bills")).toBeVisible();
    await proof(page, "purchase/08-what-it-pays");
    await page.getByRole("button", { name: "Post payment" }).click();
    await expect(page.getByRole("heading", { name: "Paid bills" })).toBeVisible();
    await page.goto(bill);
    await expect(page.getByText("৳300.00").first()).toBeVisible();
    await proof(page, "purchase/09-bill-partly-paid");
    await expect(page.getByRole("button", { name: "Reverse" })).toHaveCount(0);
  });

  test("cannot receive more than was ordered, or enter an invoice twice", async ({ page }) => {
    const item = await newItem(page, "RAW_MATERIAL", "Pigment");
    const { id, supplier } = await approvedOrder(page, item, { quantity: "10", unitCost: "5" });
    await page.goto(`/goods-receipts/new?order=${id}`);
    await page.getByLabel("Accepted").fill("11");
    await page.getByRole("button", { name: "Save" }).click();
    const alert = page.getByRole("alert").filter({ hasText: "than was ordered" });
    await expect(alert).toContainText("Left: 10.");
    await proof(page, "purchase/10-more-than-ordered");
    await page.getByLabel("Accepted").fill("4");
    await page.getByRole("button", { name: "Save" }).click();
    await act(page, "Confirm receipt");

    const enterBill = async () => {
      await page.getByRole("link", { name: "Enter bill" }).click();
      await page.getByLabel("Invoice number").fill("SAME-1");
      await page.getByRole("button", { name: "Save" }).click();
    };
    await enterBill();
    await expect(page.getByText("Draft", { exact: true })).toBeVisible();
    await page.goto(`/goods-receipts/new?order=${id}`);
    await page.getByRole("button", { name: "Save" }).click();
    await act(page, "Confirm receipt");
    await enterBill();
    await expect(page.getByRole("alert").filter({ hasText: "already entered" })).toBeVisible();
    await proof(page, "purchase/11-invoice-twice");

    await page.goto(`/purchase-orders?search=${encodeURIComponent(supplier)}`);
    await expect(rowOf(page, supplier)).toContainText("Due");
    await page.goto(`/purchase-orders/${id}`);
    await expect(page.getByText("Received", { exact: true }).first()).toBeVisible();
  });

  test("returns goods after the bill, which lowers what we owe", async ({ page }) => {
    const item = await newItem(page, "RAW_MATERIAL", "Hardener");
    const { id } = await approvedOrder(page, item, { quantity: "10", unitCost: "100" });
    await page.goto(`/goods-receipts/new?order=${id}`);
    await page.getByRole("button", { name: "Save" }).click();
    await act(page, "Confirm receipt");
    const receipt = page.url();
    await page.getByRole("link", { name: "Enter bill" }).click();
    await page.getByLabel("Invoice number").fill("R-1");
    await page.getByRole("button", { name: "Save" }).click();
    await act(page, "Post");
    const bill = page.url();

    await page.goto(receipt);
    await page.getByRole("link", { name: "Return goods" }).click();
    await page.getByLabel("Reason").fill("Wrong colour");
    await page.getByLabel("Goes back").fill("2");
    await page.getByRole("button", { name: "Save" }).click();
    await act(page, "Post return");
    await expect(page.getByText("৳200.00")).toBeVisible();
    await proof(page, "purchase/12-return");
    await page.goto(bill);
    await expect(page.getByText("৳800.00")).toBeVisible();
    await page.goto(receipt);
    await expect(page.getByRole("button", { name: "Reverse" })).toHaveCount(0);
  });

  test("keeps papers with an order, and refuses other files", async ({ page }) => {
    const item = await newItem(page, "RAW_MATERIAL", "Filler");
    const { id } = await approvedOrder(page, item, { quantity: "1", unitCost: "1" });
    await page.goto(`/purchase-orders/${id}`);
    const input = page.getByLabel("Add a file").and(page.locator("input"));
    await input.setInputFiles({ name: "offer.png", mimeType: "image/png", buffer: picture });
    await expect(page.getByRole("link", { name: "offer.png" })).toBeVisible();
    await input.setInputFiles({ name: "x.pdf", mimeType: "application/pdf", buffer: Buffer.from("<b>") });
    await expect(page.getByRole("alert").filter({ hasText: "cannot be used" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Remove offer.png" })).toHaveCount(0);
  });

  test("adds a bank account and pays by cheque from it", async ({ page }) => {
    const [bank, supplier] = [unique("Bank"), unique("Supplier")];
    const { code } = await save(page, "/suppliers", { name: supplier, paymentDays: 0 });
    await page.goto("/settings/money-accounts");
    await page.getByRole("button", { name: "Add account" }).click();
    await page.getByRole("dialog").getByLabel("Name").fill(bank);
    await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
    await expect(rowOf(page, bank)).toContainText("Bank account");
    await proof(page, "purchase/13-cash-and-bank");

    await page.goto("/supplier-payments/new");
    await page.getByLabel("Supplier").selectOption({ label: `${supplier} (${code})` });
    await page.getByLabel("Amount").fill("5000");
    await page.getByLabel("Method").selectOption({ label: "Cheque" });
    await page.getByLabel("Paid from").selectOption({ label: bank });
    await page.getByLabel("Cheque number").fill("000123");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("The whole amount becomes an advance.")).toBeVisible();
    await page.getByRole("button", { name: "Post payment" }).click();
    await expect(page.getByText("Posted", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Use the advance for bills" })).toBeVisible();

    await act(page, "Reverse", "The cheque came back");
    await expect(page.getByText("Reversed", { exact: true })).toBeVisible();
    await proof(page, "purchase/14-payment-reversed");
  });

  test("the store receives goods without seeing any price", async ({ page, browser }) => {
    const item = await newItem(page, "RAW_MATERIAL", "Sand");
    const { id, supplier } = await approvedOrder(page, item, { quantity: "10", unitCost: "777" });
    const context = await browser.newContext({ storageState: sessionFile("factory") });
    const store = await context.newPage();
    await store.goto(`/purchase-orders/${id}`);
    await expect(store.getByText(supplier)).toBeVisible();
    await expect(store.getByText("৳")).toHaveCount(0);
    await store.getByRole("link", { name: "Receive goods" }).click();
    await store.getByLabel("Accepted").fill("9");
    await store.getByLabel("Damaged").fill("1");
    await store.getByRole("button", { name: "Save" }).click();
    await act(store, "Confirm receipt");
    await expect(store.getByText("Posted", { exact: true })).toBeVisible();
    await expect(store.getByText("৳")).toHaveCount(0);
    await expect(store.getByRole("link", { name: "Enter bill" })).toHaveCount(0);
    await proof(store, "purchase/15-store-sees-no-price");
    await context.close();
  });
});

for (const role of ["sales", "factory"] as const) {
  test.describe(role, () => {
    test.use({ storageState: sessionFile(role) });
    test("cannot open bills and payments", async ({ page, request }) => {
      for (const path of ["/supplier-bills", "/supplier-payments", "/purchase-orders/new"]) {
        await page.goto(path);
        await expect(page.getByText("You do not have access to this page")).toBeVisible();
      }
      expect((await request.get("/api/v1/supplier-bills")).status()).toBe(403);
    });
  });
}

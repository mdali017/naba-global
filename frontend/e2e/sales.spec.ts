import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { act, newDealer, newItem, rowOf, salesOrder, save, sold, test } from "./helpers";
import { proof } from "./proof";
import { sessionFile } from "./users";

const goods = (page: Page, name: string, price: string, quantity: string) =>
  newItem(page, "FINISHED_GOOD", name, { quantity, unitCost: "60" }, { dealerPrice: price });

test.describe("company admin", () => {
  test.use({ storageState: sessionFile("admin") });

  test("orders 100, delivers 40, and 60 stay reserved", async ({ page }) => {
    const item = await goods(page, "Roof coat", "100", "150");
    const dealer = await newDealer(page);

    await page.goto("/orders/new");
    await page.getByLabel("Dealer", { exact: true }).selectOption({ label: dealer.label });
    const line = page.getByRole("group", { name: "Item 1" });
    await line.getByLabel("Item", { exact: true }).selectOption({ label: item.label });
    await line.getByLabel("Quantity").fill("১০০");
    // Price, stock and credit come from the server while the order is written.
    await expect(line.getByText("List price: ৳100.00")).toBeVisible();
    await expect(line.getByText("Free in stock: 150")).toBeVisible();
    await expect(page.getByText("৳10,000.00").first()).toBeVisible();
    await expect(page.getByText("This order fits the credit rules.")).toBeVisible();
    await page.getByText("This order fits the credit rules.").scrollIntoViewIfNeeded();
    await proof(page, "sales/01-new-order");
    await page.getByRole("button", { name: "Save" }).click();
    await act(page, "Send for approval");
    await expect(page.getByText("Waiting for approval")).toBeVisible();
    await expect(page.getByRole("dialog")).toBeHidden();
    await proof(page, "sales/02-waits-for-approval");
    await act(page, "Approve");
    await expect(page.getByText("Approved", { exact: true })).toBeVisible();
    const order = page.url();

    await page.getByRole("link", { name: "Deliver", exact: true }).click();
    await expect(page.getByLabel("Goes out")).toHaveValue("100");
    await page.getByLabel("Goes out").fill("40");
    await page.getByLabel("Vehicle").fill("SAMPLE-33-0000");
    await page.getByLabel("Driver").fill("Sample Driver");
    await proof(page, "sales/03-delivery");
    await page.getByRole("button", { name: "Save" }).click();
    await act(page, "Confirm delivery");
    await expect(page.getByText("Posted", { exact: true })).toBeVisible();
    await page.getByRole("link", { name: /^INV-/ }).click();
    await expect(page.getByText("Not paid yet")).toBeVisible();
    await expect(page.getByText("৳4,000.00").first()).toBeVisible();
    await expect(rowOf(page, "Roof coat")).toContainText("40 Piece");
    await proof(page, "sales/04-invoice");

    await page.goto(order);
    await expect(page.getByText("Partly delivered")).toBeVisible();
    await expect(rowOf(page, "Roof coat")).toContainText(/Delivered40.*60/);
    await proof(page, "sales/05-order-partly-delivered");
    await page.goto(`/inventory/${item.id}`);
    await expect(page.getByText("110 Piece").first()).toBeVisible();
    await expect(page.getByText("60 Piece").first()).toBeVisible();
    await proof(page, "sales/06-stock-reserved");
  });

  test("40,000 due, 30,000 undelivered and 40,000 new is above a limit of 1,00,000", async ({
    page,
  }) => {
    const item = await goods(page, "Tile glue", "1000", "200");
    const dealer = await newDealer(page, {
      creditMode: "LIMITED",
      creditLimit: "100000",
      openingBalance: "40000",
    });
    await salesOrder(page, dealer.id, { item, quantity: "30" });

    await page.goto(`/orders/new?dealer=${dealer.id}`);
    await page.getByLabel("Item", { exact: true }).selectOption({ label: item.label });
    await page.getByLabel("Quantity").fill("40");
    await expect(page.getByText("৳1,10,000.00")).toBeVisible();
    await expect(page.getByRole("alert").getByText("This is above the credit limit.")).toBeVisible();
    await page.getByRole("heading", { name: "Credit check" }).scrollIntoViewIfNeeded();
    await proof(page, "sales/07-above-the-limit");
    await page.getByRole("button", { name: "Save" }).click();
    await act(page, "Send for approval");
    await expect(page.getByText("Waiting for approval")).toBeVisible();
    await expect(page.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);

    await page.getByRole("button", { name: "Approve anyway" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Why it is allowed").fill("Pays on Sunday");
    await proof(page, "sales/08-approve-anyway");
    await dialog.getByRole("button", { name: "Approve anyway" }).click();
    await expect(page.getByText("Approved", { exact: true })).toBeVisible();
    await expect(page.getByText("Pays on Sunday")).toBeVisible();
    await page.goto("/audit-log?area=order");
    await expect(rowOf(page, "Approved an order against the credit rules").first()).toBeVisible();
  });

  test("does not promise the same goods twice", async ({ page }) => {
    const item = await goods(page, "Sealer", "100", "10");
    await salesOrder(page, (await newDealer(page)).id, { item, quantity: "8" });
    const id = randomUUID();
    const { id: dealerId } = await newDealer(page);
    const lines = [{ itemId: item.id, unitId: item.unitId, quantity: "3" }];
    const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date());
    await save(page, "/orders", { id, dealerId, date, lines });
    await save(page, `/orders/${id}/submit`);
    await page.goto(`/orders/${id}`);
    await act(page, "Approve");
    await expect(page.getByRole("dialog").getByRole("alert")).toContainText("Available: 2.");
    await proof(page, "sales/09-not-enough-stock");
  });

  test("takes goods back: good ones to stock, damaged ones as a loss", async ({ page }) => {
    const item = await goods(page, "Primer", "100", "20");
    const dealer = await newDealer(page);
    const invoice = await sold(page, dealer.id, { item, quantity: "10" });
    await page.goto(`/invoices/${invoice.id}`);
    await page.getByRole("link", { name: "Goods came back" }).click();
    await page.getByLabel("Reason").fill("Wrong colour");
    await page.getByLabel("Good", { exact: true }).fill("3");
    await page.getByLabel("Damaged").fill("8");
    await page.getByRole("button", { name: "Save" }).click();
    const alert = page.getByRole("main").getByRole("alert");
    await expect(alert).toContainText("than was sold. At most: 10.");
    await proof(page, "sales/10-goods-came-back");
    await page.getByLabel("Damaged").fill("1");
    await page.getByRole("button", { name: "Save" }).click();
    await act(page, "Send for approval");
    await act(page, "Approve");
    await expect(page.getByText("Posted", { exact: true })).toBeVisible();
    await expect(page.getByText("৳400.00").first()).toBeVisible();
    await proof(page, "sales/11-credit-note");

    await page.goto(`/invoices/${invoice.id}`);
    await expect(page.getByText("৳600.00").first()).toBeVisible();
    await proof(page, "sales/12-invoice-after-return");
    await page.goto(`/inventory/${item.id}`);
    await expect(page.getByText("13 Piece").first()).toBeVisible();
  });

  test("prints an invoice in both languages", async ({ page }) => {
    const item = await goods(page, "Mortar", "100", "5");
    const dealer = await newDealer(page);
    const invoice = await sold(page, dealer.id, { item, quantity: "1" });
    await page.goto(`/invoices/${invoice.id}`);
    for (const [button, language] of [["বাংলা", "bn"], ["English", "en"]] as const) {
      await page.getByRole("main").getByRole("button", { name: "Print" }).click();
      const dialog = page.getByRole("dialog");
      if (language === "bn") await proof(page, "sales/13-print");
      const answer = page.waitForResponse((response) => response.url().includes("/pdf?"));
      await dialog.getByRole("button", { name: button }).click();
      const pdf = await answer;
      expect(pdf.url()).toContain(`language=${language}`);
      expect(pdf.headers()["content-type"]).toBe("application/pdf");
      await expect(dialog).toBeHidden();
    }
  });

  test("exports orders and invoices to Excel", async ({ page }) => {
    for (const list of ["orders", "invoices"]) {
      await page.goto(`/${list}`);
      const download = page.waitForEvent("download");
      await page.getByRole("button", { name: "Export" }).click();
      expect((await download).suggestedFilename()).toBe(`${list}.xlsx`);
    }
  });
});

test.describe("sales executive", () => {
  test.use({ storageState: sessionFile("sales") });

  test("orders for their own dealers only, and approves nothing", async ({ page, browser }) => {
    const admin = await (await browser.newContext({ storageState: sessionFile("admin") })).newPage();
    const people = (await (await admin.request.get("/api/v1/dealers/executives")).json()).data;
    const salesExecutiveId = people.find((one: { name: string }) => one.name === "Test sales").id;
    const item = await goods(admin, "Grout", "100", "50");
    const mine = await newDealer(admin, { salesExecutiveId });
    const other = await newDealer(admin);

    await page.goto("/orders/new");
    const dealers = page.getByLabel("Dealer", { exact: true });
    await dealers.selectOption({ label: mine.label });
    await expect(dealers.getByRole("option", { name: other.label })).toHaveCount(0);
    await page.getByLabel("Item", { exact: true }).selectOption({ label: item.label });
    await page.getByLabel("Quantity").fill("5");
    await expect(page.getByText("৳500.00").first()).toBeVisible();
    await page.getByRole("button", { name: "Save" }).click();
    await act(page, "Send for approval");
    await expect(page.getByText("Waiting for approval")).toBeVisible();
    await expect(page.getByRole("button", { name: "Approve" })).toHaveCount(0);
    await proof(page, "sales/14-sales-cannot-approve");

    const invoice = await sold(admin, mine.id, { item, quantity: "2" });
    await page.goto(`/invoices/${invoice.id}`);
    await expect(rowOf(page, "Grout")).toContainText("2 Piece");
    await expect(page.getByRole("columnheader", { name: "Cost" })).toHaveCount(0);
    const theirs = await sold(admin, other.id, { item, quantity: "1" });
    await page.goto(`/invoices/${theirs.id}`);
    await expect(page.getByRole("main").getByRole("alert")).toContainText("not found");
    await admin.context().close();
  });
});

test.describe("store", () => {
  test.use({ storageState: sessionFile("factory") });

  test("delivers, but sees no invoice and no credit", async ({ page, browser }) => {
    const admin = await (await browser.newContext({ storageState: sessionFile("admin") })).newPage();
    const item = await goods(admin, "Putty", "100", "10");
    const order = await salesOrder(admin, (await newDealer(admin)).id, { item, quantity: "4" });
    await admin.context().close();

    await page.goto(`/orders/${order}`);
    await expect(page.getByText("Approved", { exact: true })).toBeVisible();
    await page.getByRole("link", { name: "Deliver", exact: true }).click();
    await page.getByRole("button", { name: "Save" }).click();
    await act(page, "Confirm delivery");
    await expect(page.getByText("Posted", { exact: true })).toBeVisible();
    await expect(page.getByText("INV-")).toHaveCount(0);
    await proof(page, "sales/15-store-delivers");
    await page.goto("/invoices");
    await expect(page.getByText("You do not have access to this page")).toBeVisible();
  });
});

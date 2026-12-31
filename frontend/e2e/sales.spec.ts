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
    await page.getByLabel("Dealer", { exact: true }).selectOption({ label: dealer.name });
    const line = page.getByRole("group", { name: "Item 1" });
    await line.getByLabel("Product", { exact: true }).selectOption({ value: item.id });
    await expect(line.getByLabel("Unit price")).toHaveValue("100");
    await line.getByLabel("Quantity").fill("১০০");
    // Price, stock and credit come from the server while the order is written.
    await expect(line.getByText("List price: ৳100.00")).toBeVisible();
    await expect(line.getByText("Free in stock: 150")).toBeVisible();
    await expect(page.getByText("৳10,000.00").first()).toBeVisible();
    await proof(page, "sales/01-new-order");
    await page.getByRole("button", { name: "Create order" }).click();
    await expect(page.getByText("This order fits the credit rules.")).toBeVisible();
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
    await page.getByLabel("Product", { exact: true }).selectOption({ value: item.id });
    await page.getByLabel("Quantity").fill("40");
    await expect(page.getByText("৳40,000.00").first()).toBeVisible();
    await expect(page.getByRole("heading", { name: "Credit check" })).toHaveCount(0);
    await proof(page, "sales/07-above-the-limit");
    await page.getByRole("button", { name: "Create order" }).click();
    await expect(page.getByText("৳1,10,000.00")).toBeVisible();
    await expect(page.getByRole("alert").getByText("This is above the credit limit.")).toBeVisible();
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

  test("records a cash advance from the New order summary and updates due", async ({ page }) => {
    const item = await goods(page, "Advance Coat", "500", "20");
    const dealer = await newDealer(page);

    await page.goto("/orders/new");
    await page.getByLabel("Dealer", { exact: true }).selectOption({ label: dealer.name });
    await page.getByLabel("Product", { exact: true }).selectOption({ value: item.id });
    await page.getByLabel("Quantity").fill("4");
    await expect(page.getByText("৳2,000.00").first()).toBeVisible();
    await page.getByLabel("Advance / Paid now").fill("750");
    await expect(page.getByText("− ৳750.00")).toBeVisible();
    await expect(page.getByText("৳1,250.00")).toBeVisible();
    await page.getByRole("button", { name: "Create order" }).click();
    await expect(page.getByText("Processing", { exact: true })).toBeVisible();
    await expect(rowOf(page, "Posted")).toContainText("৳750.00");

    // Order invoice and money receipt PDFs are downloadable immediately after saving.
    await page.getByRole("main").getByRole("button", { name: "Print" }).click();
    const printDialog = page.getByRole("dialog");
    await expect(printDialog.getByRole("group", { name: "Order invoice" })).toBeVisible();
    await expect(printDialog.getByRole("group", { name: /Payment invoice/ })).toBeVisible();
    const pdfWait = page.waitForResponse((response) => response.url().includes("/orders/") && response.url().includes("/pdf?"));
    await printDialog.getByRole("group", { name: "Order invoice" }).getByRole("button", { name: "English" }).click();
    const pdf = await pdfWait;
    expect(pdf.headers()["content-type"]).toBe("application/pdf");
    await expect(printDialog).toBeHidden();

    // Both the Order invoice and Payment invoice appear immediately on /invoices, newest first.
    await page.goto("/invoices");
    await expect(rowOf(page, dealer.name).filter({ hasText: "Order invoice" })).toBeVisible();
    await expect(rowOf(page, dealer.name).filter({ hasText: "Payment invoice" })).toBeVisible();
    await rowOf(page, dealer.name).filter({ hasText: "Payment invoice" }).first().getByRole("button", { name: /^View MR-/ }).click();
    const invPreview = page.getByRole("dialog", { name: /^Payment invoice — MR-/ });
    await expect(invPreview.locator("iframe")).toBeVisible();
    await invPreview.getByRole("button", { name: "Close" }).first().click();

    await page.goto("/payments");
    await expect(rowOf(page, dealer.name)).toContainText("৳750.00");
    await expect(rowOf(page, dealer.name)).toContainText("Posted");
  });

  test("adds a new walk-in dealer right from the New order modal", async ({ page }) => {
    const item = await goods(page, "Quick Paint", "300", "10");
    const walkInName = `Walk In ${randomUUID().slice(0, 6)}`;

    await page.goto("/orders");
    await expect(page.getByLabel("Status").locator("option")).toHaveText([
      "All",
      "Processing",
      "Complete",
      "Cancel",
    ]);
    await page.getByRole("main").getByRole("button", { name: "New order" }).click();
    const orderDialog = page.getByRole("dialog", { name: "New order" });
    await orderDialog.getByLabel("Product", { exact: true }).selectOption({ value: item.id });
    await orderDialog.getByLabel("Quantity").fill("2");
    // Required Dealer is missing, so both submit buttons stay disabled.
    await expect(orderDialog.getByRole("button", { name: "Create order" })).toBeDisabled();
    await expect(orderDialog.getByRole("button", { name: "Create & invoice" })).toBeDisabled();

    await orderDialog.getByRole("button", { name: "Quick add dealer" }).click();
    const dealerDialog = page.getByRole("dialog", { name: "Quick add dealer" });
    await dealerDialog.getByLabel("Business name").fill(walkInName);
    await dealerDialog.getByLabel("Mobile").fill("01711223344");
    await dealerDialog.getByLabel("Delivery address").fill("Mirpur 10, Dhaka");
    await dealerDialog.getByRole("button", { name: "Save" }).click();
    await expect(dealerDialog).toBeHidden();

    // Order form stays open with product kept, new dealer selected, and address filled.
    await expect(orderDialog).toBeVisible();
    await expect(page).toHaveURL("/orders");
    await expect(orderDialog.getByLabel("Dealer", { exact: true }).locator("option:checked")).toHaveText(walkInName);
    await expect(orderDialog.getByLabel("Delivery address")).toHaveValue("Mirpur 10, Dhaka");
    await expect(orderDialog.getByText("৳600.00").first()).toBeVisible();
    const pdfWait = page.waitForResponse((response) => response.url().includes("/orders/") && response.url().includes("/pdf?"));
    await orderDialog.getByRole("button", { name: "Create & invoice" }).click();
    const pdf = await pdfWait;
    expect(pdf.headers()["content-type"]).toBe("application/pdf");
    const previewDialog = page.getByRole("dialog", { name: /^Order invoice — SO-/ });
    await expect(previewDialog.locator("iframe")).toBeVisible();
    const downloadWait = page.waitForEvent("download");
    await previewDialog.getByRole("button", { name: "Download PDF" }).click();
    await downloadWait;
    await previewDialog.getByRole("button", { name: "Close" }).first().click();
    await expect(previewDialog).toBeHidden();
    await expect(page).toHaveURL("/orders");
    await expect(rowOf(page, walkInName)).toContainText("Processing");
    await expect(rowOf(page, walkInName)).toContainText("৳600.00");

    // View, Edit, Payment, and Delete all work in modals right on /orders.
    const row = rowOf(page, walkInName);
    await row.getByRole("button", { name: /^View SO-/ }).click();
    const viewDialog = page.getByRole("dialog");
    await expect(viewDialog.getByText(walkInName)).toBeVisible();
    await viewDialog.getByRole("button", { name: "Close" }).first().click();

    await row.getByRole("button", { name: /^Payment for SO-/ }).click();
    const payDialog = page.getByRole("dialog", { name: /^Payment for SO-/ });
    await payDialog.getByLabel("Amount", { exact: true }).fill("200");
    // Due updates immediately on typing inside the Payment modal.
    await expect(payDialog.getByText("৳400.00").first()).toBeVisible();
    await expect(payDialog.getByText("৳200.00").first()).toBeVisible();
    const payPdfWait = page.waitForResponse((response) => response.url().includes("/payments/") && response.url().includes("/pdf?"));
    await payDialog.getByRole("button", { name: "Save & invoice" }).click();
    expect((await payPdfWait).headers()["content-type"]).toBe("application/pdf");
    const payPreview = page.getByRole("dialog", { name: /^Payment invoice — / });
    await expect(payPreview.locator("iframe")).toBeVisible();
    const payDownloadWait = page.waitForEvent("download");
    await payPreview.getByRole("button", { name: "Download PDF" }).click();
    await payDownloadWait;
    await payPreview.getByRole("button", { name: "Close" }).first().click();
    await expect(payPreview).toBeHidden();

    await row.getByRole("button", { name: /^View SO-/ }).click();
    await expect(page.getByRole("dialog").getByText("৳400.00")).toBeVisible();
    await page.getByRole("dialog").getByRole("button", { name: "Close" }).first().click();

    // Edit modal shows already-paid payment as locked, subtracts it from total, and previews invoice PDF.
    await row.getByRole("button", { name: /^Edit SO-/ }).click();
    const editDialog = page.getByRole("dialog", { name: /^Edit SO-/ });
    await expect(editDialog.getByText("Already paid amounts cannot be changed here.")).toBeVisible();
    await expect(editDialog.getByText("− ৳200.00")).toBeVisible();
    await expect(editDialog.getByText("৳400.00")).toBeVisible();
    const receiptPdfWait = page.waitForResponse((response) => response.url().includes("/payments/") && response.url().includes("/pdf?"));
    await editDialog.getByRole("button", { name: "Invoice PDF" }).click();
    expect((await receiptPdfWait).headers()["content-type"]).toBe("application/pdf");
    const receiptPreview = page.getByRole("dialog", { name: /^Payment invoice — / });
    await expect(receiptPreview.locator("iframe")).toBeVisible();
    const receiptDownloadWait = page.waitForEvent("download");
    await receiptPreview.getByRole("button", { name: "Download PDF" }).click();
    await receiptDownloadWait;
    await receiptPreview.getByRole("button", { name: "Close" }).first().click();
    await editDialog.getByRole("button", { name: "Cancel" }).click();

    await row.getByRole("button", { name: /^Delete SO-/ }).click();
    const delDialog = page.getByRole("dialog", { name: /^Delete order SO-/ });
    await delDialog.getByLabel("Reason").fill("Duplicate test");
    await delDialog.getByRole("button", { name: "Delete" }).click();
    await expect(rowOf(page, walkInName)).toContainText("Cancel");

    // Cancelled orders appear on Sales returns, and Deliveries shows only Complete orders.
    await page.goto("/returns");
    await expect(rowOf(page, walkInName)).toContainText("Cancel");
    await page.goto("/deliveries");
    await expect(page.getByText(walkInName)).toHaveCount(0);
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
    await dealers.selectOption({ label: mine.name });
    await expect(dealers.getByRole("option", { name: other.name })).toHaveCount(0);
    await page.getByLabel("Product", { exact: true }).selectOption({ value: item.id });
    await page.getByLabel("Quantity").fill("5");
    await expect(page.getByText("৳500.00").first()).toBeVisible();
    await page.getByRole("button", { name: "Create order" }).click();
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

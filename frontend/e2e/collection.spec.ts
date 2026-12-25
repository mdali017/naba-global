import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";
import { act, newDealer, newItem, rowOf, save, sold, today } from "./helpers";
import { proof } from "./proof";
import { sessionFile } from "./users";

const goods = (page: Page) =>
  newItem(
    page,
    "FINISHED_GOOD",
    "Coat",
    { quantity: "1000", unitCost: "60" },
    { dealerPrice: "100" },
  );
const card = (page: Page, label: string) =>
  page.getByRole("main").getByText(label, { exact: true }).first().locator("..");

test.describe("company admin", () => {
  test.use({ storageState: sessionFile("admin") });

  test("10,000 + 50,000 - 20,000 - 5,000 is 35,000, and a waiting cheque changes nothing", async ({
    page,
  }) => {
    const dealer = await newDealer(page, { openingBalance: "10000" });
    const invoice = await sold(page, dealer.id, { item: await goods(page), quantity: "500" });

    await page.goto(`/payments/new?dealer=${dealer.id}`);
    await expect(page.getByText("Owes ৳60,000.00 now.")).toBeVisible();
    await page.getByLabel("Amount").fill("২০,০০০");
    await proof(page, "collection/01-new-payment");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("To be checked")).toBeVisible();
    // The balance from before is the oldest, so it goes first.
    await expect(page.getByRole("listitem").filter({ hasText: "Opening balance" })).toContainText(
      "৳10,000.00",
    );
    await expect(page.getByText("For invoices and dues")).toBeVisible();
    await proof(page, "collection/02-what-it-settles");
    await page.getByRole("button", { name: "Confirm payment" }).click();
    await expect(page.getByText("Posted", { exact: true })).toBeVisible();

    const { lines } = (await (await page.request.get(`/api/v1/invoices/${invoice.id}`)).json()).data;
    const note = randomUUID();
    await save(page, "/sales-returns", {
      id: note,
      invoiceId: invoice.id,
      date: today(),
      reason: "Came back",
      lines: [{ invoiceLineId: lines[0].id, good: "50" }],
    });
    await save(page, `/sales-returns/${note}/submit`);
    await save(page, `/sales-returns/${note}/approve`);
    const account = `/payments/dues/${dealer.id}`;
    await page.goto(account);
    await expect(card(page, "Due")).toContainText("৳35,000.00");

    await page.getByRole("link", { name: "Add payment" }).click();
    await page.getByLabel("Amount").fill("15000");
    await page.getByLabel("Method").selectOption({ label: "Cheque" });
    await page.getByLabel("Cheque number").fill("CHQ-778");
    await page.getByLabel("Bank of the cheque").fill("Sample Bank");
    await proof(page, "collection/03-cheque");
    await page.getByRole("button", { name: "Save" }).click();
    await page.getByRole("button", { name: "Accept cheque" }).click();
    await expect(page.getByText("Cheque not cleared yet")).toBeVisible();
    const cheque = page.url();
    await page.goto(account);
    await expect(card(page, "Due")).toContainText("৳35,000.00");
    await expect(card(page, "Cheques waiting")).toContainText("৳15,000.00");
    await proof(page, "collection/04-cheque-waits");

    await page.goto(cheque);
    await page.getByRole("button", { name: "Cheque cleared" }).click();
    await expect(page.getByText("Posted", { exact: true })).toBeVisible();
    await page.goto(account);
    await expect(card(page, "Due")).toContainText("৳20,000.00");
    await proof(page, "collection/05-cheque-cleared");
    await page.goto(cheque);
    await act(page, "Cheque bounced", "The bank took it back");
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(page.getByText("Cheque bounced", { exact: true })).toBeVisible();
    await page.goto(account);
    await expect(card(page, "Due")).toContainText("৳35,000.00");
    await proof(page, "collection/06-cheque-bounced");

    await page.getByRole("link", { name: "Statement" }).click();
    await expect(rowOf(page, "Opening balance")).toContainText("৳10,000.00");
    await expect(rowOf(page, "Reversed: Payment")).toContainText("৳35,000.00");
    await proof(page, "collection/07-statement");
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export" }).click();
    expect((await download).suggestedFilename()).toMatch(/^statement-D-\d+\.xlsx$/);
  });

  test("keeps what is too much as an advance, uses it for the next invoice, or gives it back", async ({
    page,
  }) => {
    const item = await goods(page);
    const dealer = await newDealer(page);
    await sold(page, dealer.id, { item, quantity: "10" });
    await page.goto(`/payments/new?dealer=${dealer.id}&amount=1500`);
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("For invoices and dues").locator("../..")).toContainText("৳500.00");
    await page.getByRole("button", { name: "Confirm payment" }).click();
    await expect(page.getByText("Posted", { exact: true })).toBeVisible();

    const next = await sold(page, dealer.id, { item, quantity: "3" });
    await page.goto(`/invoices/${next.id}`);
    await expect(page.getByText("Paid", { exact: true }).first()).toBeVisible();
    await expect(card(page, "Still to pay")).toContainText("৳0.00");

    await page.goto(`/payments/dues/${dealer.id}`);
    await expect(card(page, "Advance")).toContainText("৳200.00");
    await page.getByRole("link", { name: "Give money back" }).click();
    await expect(page.getByText("৳200.00 can be given back.")).toBeVisible();
    await page.getByLabel("Amount").fill("201");
    await page.getByLabel("Reason").fill("Asked for it");
    await page.getByRole("button", { name: "Save" }).click();
    await act(page, "Confirm refund");
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("alert")).toContainText("Only 200 of the advance is left");
    await dialog.getByRole("button", { name: "Back" }).click();
    await page.getByRole("link", { name: "Edit" }).click();
    await page.getByLabel("Amount").fill("200");
    await page.getByRole("button", { name: "Save" }).click();
    await act(page, "Confirm refund");
    await expect(page.getByText("Posted", { exact: true })).toBeVisible();
    await proof(page, "collection/08-refund");
  });

  test("shows dues by age and reminds of the dealers to call", async ({ page }) => {
    const day = (ago: number) =>
      new Date(Date.parse(today()) - ago * 86_400_000).toISOString().slice(0, 10);
    const dealer = await newDealer(page, {
      creditDays: 0,
      openingBalance: "7500",
      openingDate: day(45),
    });
    const search = encodeURIComponent(dealer.name);
    await page.goto(`/payments/dues?search=${search}`);
    await expect(rowOf(page, dealer.name)).toContainText("৳7,500.00");
    await page.getByLabel("Columns").selectOption({ label: "By age" });
    await expect(page.getByRole("columnheader", { name: "31–60 days late" })).toBeVisible();
    await expect(card(page, "31–60 days late")).toContainText("৳7,500.00");
    await proof(page, "collection/09-by-age");

    await rowOf(page, dealer.name).getByRole("link").click();
    await expect(page.getByText("Overdue").first()).toBeVisible();
    await page.getByRole("button", { name: "Add follow-up" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Note").fill("Promised to pay on Sunday");
    await dialog.getByLabel("Remind on").fill(today());
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText("Promised to pay on Sunday")).toBeVisible();
    await proof(page, "collection/10-follow-up");

    await page.goto("/payments/dues");
    await expect(page.getByText(/Follow-ups due today or earlier: \d/)).toBeVisible();
    await page.getByRole("button", { name: "Show them" }).click();
    await page.getByLabel("Search").fill(dealer.name);
    await expect(rowOf(page, dealer.name)).toBeVisible();
    await proof(page, "collection/11-to-call-now");
    await rowOf(page, dealer.name).getByRole("link").click();
    await page.getByRole("button", { name: "Mark as done" }).click();
    await expect(page.getByText("Done", { exact: true })).toBeVisible();
  });
});

test.describe("sales executive", () => {
  test.use({ storageState: sessionFile("sales") });

  test("claims what they collected, and accounts confirms it", async ({ page, browser }) => {
    const as = async (role: "admin" | "accounts") =>
      (await browser.newContext({ storageState: sessionFile(role) })).newPage();
    const [admin, accounts] = [await as("admin"), await as("accounts")];
    const people = (await (await admin.request.get("/api/v1/dealers/executives")).json()).data;
    const salesExecutiveId = people.find((one: { name: string }) => one.name === "Test sales").id;
    const dealer = await newDealer(admin, { salesExecutiveId, openingBalance: "3000" });

    await page.goto(`/payments/new?dealer=${dealer.id}`);
    await expect(page.getByLabel("Collected by")).toHaveCount(0);
    await page.getByLabel("Amount").fill("1200");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Accounts will check this payment.")).toBeVisible();
    await expect(page.getByRole("main").getByText("Test sales")).toBeVisible();
    await expect(page.getByRole("button", { name: "Confirm payment" })).toHaveCount(0);
    await proof(page, "collection/12-sales-claims");

    await accounts.goto(page.url());
    await accounts.getByRole("button", { name: "Confirm payment" }).click();
    await expect(accounts.getByText("Posted", { exact: true })).toBeVisible();
    // Only the admin can undo it.
    await expect(accounts.getByRole("button", { name: "Reverse" })).toHaveCount(0);
    await page.goto(`/payments/dues/${dealer.id}`);
    await expect(card(page, "Due")).toContainText("৳1,800.00");
    await admin.context().close();
    await accounts.context().close();
  });
});

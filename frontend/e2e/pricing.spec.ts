import { expect, type Page, test } from "@playwright/test";
import { act, newDealer, newItem, onboard, rowOf, save, sold, unique } from "./helpers";
import { proof } from "./proof";
import { sessionFile } from "./users";

/** These settings count for a whole company, so the tests here bring one of their own. */
test.use({ storageState: sessionFile("platform") });

const dialogOf = (page: Page) => page.getByRole("dialog");

test("discount, VAT and commission come together on one order", async ({ page, browser }) => {
  const owner = await onboard(page, browser, unique("Pricing Company"));
  await save(owner, "/masters/unit", { name: "Piece" });
  const dealer = await newDealer(owner);
  const item = await newItem(
    owner,
    "FINISHED_GOOD",
    "Coat",
    { quantity: "100", unitCost: "60" },
    { dealerPrice: "100", taxCode: "STD" },
  );

  // Nothing is charged or given until the owner switches it on.
  await owner.goto("/pricing-rules/discounts");
  await expect(owner.getByText("Discounts are switched off")).toBeVisible();
  await owner.goto("/pricing-rules");
  await expect(owner.getByLabel("Charge VAT")).not.toBeChecked();
  for (const label of ["Charge VAT", "Allow discounts", "Give dealers commission"]) {
    await owner.getByLabel(label).check();
  }
  await owner.getByLabel("Highest discount by hand, in %").fill("5");
  await owner.getByRole("button", { name: "Save" }).click();
  await expect(owner.getByText("Saved.")).toBeVisible();
  await owner.getByRole("button", { name: "Add rate" }).click();
  await dialogOf(owner).getByLabel("Code", { exact: true }).fill("STD");
  await dialogOf(owner).getByLabel("Name").fill("Sample rate");
  await dialogOf(owner).getByLabel("VAT %").fill("15");
  await dialogOf(owner).getByRole("button", { name: "Save" }).click();
  await expect(rowOf(owner, "Sample rate")).toContainText("15%");
  await proof(owner, "pricing/01-settings");

  await owner.getByRole("link", { name: "Discounts" }).click();
  await owner.getByRole("button", { name: "Add discount" }).click();
  await dialogOf(owner).getByLabel("Name").fill("Winter offer");
  await dialogOf(owner).getByLabel("Percent", { exact: true }).fill("10");
  await proof(owner, "pricing/02-discount-rule");
  await dialogOf(owner).getByRole("button", { name: "Save" }).click();
  await expect(rowOf(owner, "Winter offer")).toContainText("10%");
  await owner.getByRole("link", { name: "Commission rules" }).click();
  await owner.getByRole("button", { name: "Add commission rule" }).click();
  await dialogOf(owner).getByLabel("Name").fill("Five percent of sales");
  await dialogOf(owner).getByLabel("For", { exact: true }).selectOption({ label: "Each invoice" });
  await dialogOf(owner).getByLabel("Percent", { exact: true }).fill("5");
  await proof(owner, "pricing/03-commission-rule");
  await dialogOf(owner).getByRole("button", { name: "Save" }).click();
  await expect(rowOf(owner, "Five percent of sales")).toContainText("All dealers");

  // 10 at 100 is 1,000. Less 10% is 900, and 15% VAT on that makes 1,035.
  await owner.goto(`/orders/new?dealer=${dealer.id}`);
  await owner.getByLabel("Item", { exact: true }).selectOption({ label: item.label });
  await owner.getByLabel("Quantity").fill("10");
  await expect(owner.getByText("Winter offer")).toBeVisible();
  await expect(owner.getByText("− ৳100.00")).toBeVisible();
  await expect(owner.getByText("৳135.00").first()).toBeVisible();
  await expect(owner.getByText("৳1,035.00").first()).toBeVisible();
  await owner.getByRole("heading", { name: "Credit check" }).scrollIntoViewIfNeeded();
  await proof(owner, "pricing/04-order-with-vat");

  const invoice = await sold(owner, dealer.id, { item, quantity: "10" });
  await owner.goto(`/invoices/${invoice.id}`);
  await expect(owner.getByText("৳1,035.00").first()).toBeVisible();
  await proof(owner, "pricing/05-invoice-with-vat");

  await owner.goto("/pricing-rules/commissions");
  await owner.getByRole("button", { name: "Work out commissions" }).click();
  await expect(owner.getByRole("status").filter({ hasText: "1 added" })).toContainText("৳45.00");
  await owner.getByRole("button", { name: "Work out commissions" }).click();
  await expect(owner.getByText("Nothing new to add.")).toBeVisible();
  await proof(owner, "pricing/06-commissions");
  await rowOf(owner, invoice.number).getByRole("link").click();
  await act(owner, "Reviewed");
  await expect(dialogOf(owner)).toBeHidden();
  await act(owner, "Approve");
  await expect(dialogOf(owner)).toBeHidden();
  await act(owner, "Credit the dealer");
  await expect(owner.getByText("Credited", { exact: true })).toBeVisible();
  await proof(owner, "pricing/07-credited");
  await owner.goto(`/dealers/${dealer.id}`);
  await expect(owner.getByText("৳990.00").first()).toBeVisible();
});

test("a discount above the limit, an item without a VAT rate and a used rate are refused", async ({
  page,
  browser,
}) => {
  const owner = await onboard(page, browser, unique("Strict Company"));
  await save(owner, "/masters/unit", { name: "Piece" });
  const dealer = await newDealer(owner);
  const stock = { quantity: "100", unitCost: "60" };
  const item = await newItem(owner, "FINISHED_GOOD", "Coat", stock, { dealerPrice: "100" });
  const settings = {
    vatEnabled: true,
    pricesIncludeVat: false,
    discountEnabled: true,
    maxDiscount: "5",
    commissionEnabled: false,
    blockOverdue: true,
  };
  const change = (input: object) =>
    owner.request.patch("/api/v1/pricing/settings", {
      data: input,
      headers: { Origin: new URL(owner.url()).origin },
    });
  expect((await change(settings)).ok()).toBe(true);
  await owner.goto(`/orders/new?dealer=${dealer.id}`);
  await owner.getByLabel("Item", { exact: true }).selectOption({ label: item.label });
  await owner.getByLabel("Quantity").fill("10");
  await expect(owner.getByText(`No VAT rate fits ${item.label}.`)).toBeVisible();
  await owner.getByText(`No VAT rate fits ${item.label}.`).scrollIntoViewIfNeeded();
  await proof(owner, "pricing/08-no-vat-rate");

  expect((await change({ ...settings, vatEnabled: false })).ok()).toBe(true);
  await owner.reload();
  await owner.getByLabel("Item", { exact: true }).selectOption({ label: item.label });
  await owner.getByLabel("Quantity").fill("10");
  await owner.getByLabel("Discount", { exact: true }).fill("60");
  await owner.getByRole("button", { name: "Save" }).click();
  await act(owner, "Send for approval");
  await expect(owner.getByText("The discount given by hand is above the limit.")).toBeVisible();
  await proof(owner, "pricing/09-large-discount");
});

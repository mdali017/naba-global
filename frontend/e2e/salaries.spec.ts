import { expect, test } from "@playwright/test";
import { act, rowOf, unique } from "./helpers";
import { proof } from "./proof";
import { sessionFile } from "./users";

test.describe("company admin", () => {
  test.use({ storageState: sessionFile("admin") });

  test("gives an advance, and pays a salary in two parts", async ({ page, request }) => {
    const name = unique("Rahim Test");
    const headers = { Origin: "http://localhost:3100" };
    const added = await request.post("/api/v1/employees", { data: { name }, headers });
    expect(added.status()).toBe(201);

    await page.goto("/salary-payments/payments/new");
    const employee = page.getByLabel("Employee");
    const option = employee.getByRole("option", { name });
    await employee.selectOption(await option.getAttribute("value"));
    await page.getByLabel("Amount").fill("2000");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Posted", { exact: true })).toBeVisible();

    await page.goto("/salary-payments/new");
    await employee.selectOption(await option.getAttribute("value"));
    await expect(page.getByText("Advance to work off: ৳2,000.00")).toBeVisible();
    await page.getByLabel("Salary for the month").fill("20000");
    await page.getByLabel("Deduction").fill("1000");
    await page.getByLabel("Taken off the advance").fill("2000");
    await expect(page.getByText("৳17,000.00")).toBeVisible();
    await proof(page, "salaries/01-new-salary");
    await page.getByRole("button", { name: "Save" }).click();
    await act(page, "Post salary");

    await page.getByRole("button", { name: "Pay", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByLabel("Amount")).toHaveValue("17000");
    await dialog.getByLabel("Amount").fill("১০,০০০");
    await proof(page, "salaries/02-pay-a-part");
    await dialog.getByRole("button", { name: "Pay", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("row").filter({ hasText: "৳10,000.00" })).toBeVisible();
    await page.getByRole("button", { name: "Pay", exact: true }).click();
    await expect(dialog.getByLabel("Amount")).toHaveValue("7000");
    await dialog.getByRole("button", { name: "Pay", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("row").filter({ hasText: "৳7,000.00" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Pay", exact: true })).toHaveCount(0);
    await proof(page, "salaries/03-paid");

    await page.goto(`/salary-payments?search=${encodeURIComponent(name)}`);
    await expect(rowOf(page, name)).toContainText("৳0.00");
    await proof(page, "salaries/04-list");
    await page.goto(`/salary-payments/payments?search=${encodeURIComponent(name)}`);
    await expect(rowOf(page, name)).toHaveCount(3);
    await proof(page, "salaries/05-payments");
  });
});

test.describe("factory", () => {
  test.use({ storageState: sessionFile("factory") });

  test("never sees a salary", async ({ page, request }) => {
    await page.goto("/salary-payments");
    await expect(page.getByText("You do not have access to this page")).toBeVisible();
    expect((await request.get("/api/v1/salaries")).status()).toBe(403);
  });
});

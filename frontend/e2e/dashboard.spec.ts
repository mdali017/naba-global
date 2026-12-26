import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import {
  act,
  newDealer,
  newItem,
  onboard,
  rowOf,
  save,
  sold,
  test,
  today,
  unique,
} from "./helpers";
import { proof } from "./proof";
import { sessionFile } from "./users";

const card = (page: Page, name: string) => page.getByRole("link").filter({ hasText: name });
const part = (page: Page, title: string) =>
  page.locator("section").filter({ has: page.getByRole("heading", { name: title, exact: true }) });

test.describe("a company of its own", () => {
  test.use({ storageState: sessionFile("platform") });

  test("sees the SRD example, where it comes from, and what is left to do", async ({
    page: platform,
    browser,
  }) => {
    const page = await onboard(platform, browser, unique("Dashboard Company"));
    await page.setViewportSize({ width: 1440, height: 1000 });
    await expect(card(page, "Net sales")).toContainText("৳0.00");
    await expect(part(page, "Needs attention")).toContainText("Nothing needs attention now.");
    await expect(page.getByText("Nothing was booked in these months.")).toHaveCount(2);
    await proof(page, "dashboard/01-new-company");

    // 100 pieces bought for 60 and sold for 100, half of it collected, and 1,000 spent.
    await save(page, "/masters/unit", { name: "Piece" });
    const stock = { quantity: "150", unitCost: "60" };
    const item = await newItem(page, "FINISHED_GOOD", "Roof Coat", stock, { dealerPrice: "100" });
    const dealer = await newDealer(page);
    await sold(page, dealer.id, { item, quantity: "100" });
    const chart = (await (await page.request.get("/api/v1/accounts/chart")).json()).data;
    const idOf = (key: string) =>
      chart.find((row: { systemKey: string | null }) => row.systemKey === key).id;
    const payment = {
      id: randomUUID(),
      dealerId: dealer.id,
      date: today(),
      amount: "5000",
      method: "CASH",
      accountId: idOf("cash"),
    };
    await save(page, "/payments", payment);
    await save(page, `/payments/${payment.id}/post`);
    const expense = {
      id: randomUUID(),
      type: "EXPENSE",
      date: today(),
      title: "Office rent",
      amount: "1000",
      accountId: idOf("cash"),
      otherAccountId: idOf("otherExpenses"),
    };
    await save(page, "/accounts/entries", expense);
    await save(page, `/accounts/entries/${expense.id}/approve`);
    const waiting = {
      id: randomUUID(),
      dealerId: dealer.id,
      date: today(),
      lines: [{ itemId: item.id, unitId: item.unitId, quantity: "10" }],
    };
    await save(page, "/orders", waiting);
    await save(page, `/orders/${waiting.id}/submit`);

    await page.reload();
    await expect(card(page, "Net sales")).toContainText("৳10,000.00Today: ৳10,000.00");
    await expect(card(page, "Collections")).toContainText("৳5,000.00Today: ৳5,000.00");
    await expect(card(page, "Outstanding due")).toContainText("৳5,000.00Overdue: ৳0.00");
    await expect(card(page, "Net profit")).toContainText(
      "৳3,000.00Income: ৳10,000.00Expenses: ৳7,000.00",
    );
    await expect(page.getByRole("link", { name: "Active dealers: 1" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Active products: 1" })).toBeVisible();
    await expect(part(page, "Stock now")).toContainText("৳3,000.0050 Piece");
    await expect(part(page, "Cash and bank now")).toContainText("৳4,000.00");
    await proof(page, "dashboard/02-srd-example");

    // The charts say the same in words.
    const sales = part(page, "Sales and collections");
    await sales.getByText("View as table").click();
    await expect(sales.getByRole("row").last()).toContainText(
      "Net sales৳10,000.00Collections৳5,000.00",
    );
    const result = part(page, "Income and expenses");
    await result.getByText("View as table").click();
    await expect(result.getByRole("row").last()).toContainText(
      "Income৳10,000.00Expenses৳7,000.00",
    );

    // The profit of the dashboard is that of the report.
    await card(page, "Net profit").click();
    await expect(page.getByRole("heading", { level: 1, name: "Profit and loss" })).toBeVisible();
    await expect(rowOf(page, "Net profit")).toContainText("৳3,000.00");
    await page.goBack();

    // Another period changes what was sold, and not what is owed now.
    await page.getByLabel("Period").selectOption({ label: "Last month" });
    await expect(card(page, "Net sales")).toContainText("৳0.00Today: ৳10,000.00");
    await expect(card(page, "Outstanding due")).toContainText("৳5,000.00");
    await expect(page).toHaveURL("/?period=lastMonth");
    await page.getByLabel("Period").selectOption({ label: "Other days" });
    await page.getByLabel("To", { exact: true }).fill(today());
    await expect(card(page, "Net sales")).toContainText("৳10,000.00Today");
    await proof(page, "dashboard/03-other-days");
    await page.getByLabel("Period").selectOption({ label: "This month" });
    await expect(page).toHaveURL("/");

    // The bell tells about the order that waits until the list was opened, and the list keeps it
    // until it is approved.
    const bell = page.getByRole("button", { name: /^Notifications/ });
    await expect(bell).toHaveAccessibleName("Notifications: 1");
    await bell.click();
    await proof(page, "dashboard/04-notifications");
    await expect(bell).toHaveAccessibleName("Notifications");
    await page.locator("#notices").getByRole("link", { name: "Orders waiting for approval" }).click();
    await expect(page).toHaveURL("/orders?status=PENDING");
    await page.reload();
    await expect(rowOf(page, dealer.name)).toHaveCount(1);
    await expect(bell).toHaveAccessibleName("Notifications");
    await rowOf(page, dealer.name).getByRole("link").click();
    await act(page, "Approve");
    await expect(page.getByText("Approved", { exact: true })).toBeVisible();
    // Something new: the order can be delivered.
    await expect(bell).toHaveAccessibleName("Notifications: 1");
    await bell.click();
    const notices = page.locator("#notices");
    await expect(notices.getByText("Orders waiting for approval")).toHaveCount(0);
    await notices.getByRole("link", { name: "Approved orders still to deliver" }).click();
    await expect(page).toHaveURL("/orders?open=true");
    await expect(page.getByLabel("Deliveries")).toHaveValue("true");
    await expect(rowOf(page, dealer.name)).toHaveCount(1);
  });
});

test.describe("sales", () => {
  test.use({ storageState: sessionFile("sales"), viewport: { width: 1440, height: 1000 } });

  test("sees no cost, profit or cash", async ({ page }) => {
    await page.goto("/");
    await expect(card(page, "Net sales")).toBeVisible();
    await expect(part(page, "Stock now")).toContainText("Finished goods");
    for (const hidden of ["Net profit", "Cash and bank now", "Income and expenses", "Raw materials"]) {
      await expect(page.getByText(hidden)).toHaveCount(0);
    }
    await expect(page.getByRole("link", { name: "Add expense" })).toHaveCount(0);
    // Without reports, a figure leads to the list behind it.
    await expect(card(page, "Net sales")).toHaveAttribute("href", /^\/invoices\?from=/);
    await proof(page, "dashboard/05-sales");
  });
});

test.describe("factory", () => {
  test.use({ storageState: sessionFile("factory"), viewport: { width: 1440, height: 1000 } });

  test("sees stock and orders, and no money of dealers", async ({ page }) => {
    await page.goto("/");
    await expect(part(page, "Stock now")).toContainText("Kilogram");
    await expect(part(page, "Recent orders").getByRole("link", { name: /^SO-/ }).first()).toBeVisible();
    await expect(part(page, "Needs attention")).toContainText("Approved orders still to deliver");
    for (const hidden of ["Net sales", "Collections", "Outstanding due", "Net profit", "Period"]) {
      await expect(page.getByText(hidden, { exact: true })).toHaveCount(0);
    }
    await proof(page, "dashboard/06-factory");
  });
});

test.describe("in Bangla", () => {
  test.use({ storageState: sessionFile("accounts"), viewport: { width: 1440, height: 1000 } });

  test("accounts reads the same figures, also in the dark", async ({ page, baseURL }) => {
    const url = baseURL!;
    await page.context().addCookies([
      { name: "naba_locale", value: "bn", url },
      { name: "naba_theme", value: "dark", url },
    ]);
    await page.goto("/");
    await expect(card(page, "নিট বিক্রয়")).toContainText("আজ:");
    await expect(card(page, "নিট লাভ")).toBeVisible();
    await proof(page, "dashboard/07-bangla-dark");
  });
});

test.describe("the figures on top", () => {
  test.use({ storageState: sessionFile("admin") });

  for (const locale of ["en", "bn"]) {
    test(`stay on one line in ${locale}, also with crores`, async ({ page, baseURL }) => {
      await page.context().addCookies([{ name: "naba_locale", value: locale, url: baseURL! }]);
      for (const [net, profit] of [
        ["21620.00", "5818.00"],
        ["888888888.88", "-88888888.88"],
      ]) {
        await page.route("**/api/v1/dashboard?*", async (route) => {
          const response = await route.fetch();
          const body = await response.json();
          body.data.sales.net = net;
          body.data.result.profit = profit;
          await route.fulfill({ response, json: body });
        });
        await page.goto("/");
        const amounts = page.locator("main a").getByText(/^-?৳?[\d০-৯,]+\.[\d০-৯]{2}৳?$/);
        await expect(amounts).toHaveCount(4);
        for (const width of [320, 360, 375, 640, 768, 1024, 1100, 1211, 1280, 1440, 1920]) {
          await page.setViewportSize({ width, height: 800 });
          const broken = await amounts.evaluateAll((items) =>
            items
              .filter((item) => {
                const text = document.createRange();
                text.selectNodeContents(item);
                const room = item.closest("a")!.getBoundingClientRect();
                const lines = new Set([...text.getClientRects()].map((line) => Math.round(line.top)));
                return lines.size > 1 || text.getBoundingClientRect().right > room.right;
              })
              .map((item) => item.textContent),
          );
          expect(broken, `${net} at ${width}px`).toEqual([]);
        }
        await page.unrouteAll();
      }
    });
  }
});

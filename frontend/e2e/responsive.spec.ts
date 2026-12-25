import { expect, type Page, test } from "@playwright/test";
import { newDealer, newItem, sold } from "./helpers";
import { proof } from "./proof";
import { type Role, sessionFile } from "./users";

const widths = [320, 375, 768, 1024, 1440];
type TestPage = {
  path: string;
  as?: Role;
  /** Opens the first document of this list in the API, at `path` plus its id. */
  firstOf?: string;
  /** What comes after the id. */
  after?: string;
};
const pages: TestPage[] = [
  { path: "/login" },
  { path: "/set-password" },
  { path: "/", as: "sales" },
  { path: "/", as: "factory" },
  { path: "/?period=year", as: "accounts" },
  ...[
    "/",
    "/orders",
    "/users",
    "/users/roles",
    "/users/roles/new",
    "/settings",
    "/settings/numbering",
    "/settings/lists",
    "/settings/money-accounts",
    "/settings/modules",
    "/settings/support",
    "/settings/backups",
    "/audit-log",
    "/products",
    "/products/new",
    "/dealers",
    "/dealers/new",
    "/suppliers",
    "/suppliers/new",
    "/employees",
    "/employees/new",
    "/purchase-orders",
    "/purchase-orders/new",
    "/goods-receipts",
    "/goods-receipts/new",
    "/goods-receipts/returns",
    "/supplier-bills",
    "/supplier-bills/new",
    "/supplier-payments",
    "/supplier-payments/new",
    "/inventory",
    "/inventory/adjustments",
    "/inventory/adjustments/new",
    "/production",
    "/production/new",
    "/orders/new",
    "/deliveries",
    "/deliveries/new",
    "/invoices",
    "/returns",
    "/payments",
    "/payments/new",
    "/payments/dues",
    "/payments/dues?view=ages",
    "/payments/refunds",
    "/payments/refunds/new",
    "/pricing-rules",
    "/pricing-rules/discounts",
    "/pricing-rules/commission-rules",
    "/pricing-rules/commissions",
    "/accounts",
    "/accounts/new",
    "/accounts/book",
    "/accounts/chart",
    "/accounts/journals",
    "/accounts/closing",
    "/salary-payments",
    "/salary-payments/new",
    "/salary-payments/payments",
    "/salary-payments/payments/new",
    "/reports",
    "/reports/sales",
    "/reports/sales?by=item",
    "/reports/invoices",
    "/reports/dues",
    "/reports/collections",
    "/reports/stock",
    "/reports/profit-loss",
    "/reports/trial-balance",
    "/reports/cash-book",
    "/reports/audit",
  ].map((path) => ({ path, as: "admin" as const })),
  ...[
    "/purchase-orders",
    "/goods-receipts",
    "/inventory",
    "/inventory/adjustments",
    "/orders",
    "/deliveries",
    "/invoices",
    "/payments",
    "/dealers",
  ].map((path) => ({ path: `${path}/`, firstOf: path, as: "admin" as const })),
  { path: "/returns/", firstOf: "/sales-returns", as: "admin" },
  { path: "/returns/new?invoice=", firstOf: "/invoices", as: "admin" },
  { path: "/payments/refunds/", firstOf: "/refunds", as: "admin" },
  { path: "/payments/dues/", firstOf: "/dealers", as: "admin" },
  { path: "/payments/dues/", firstOf: "/dealers", after: "/statement", as: "admin" },
  ...[
    "/platform",
    "/platform/companies/new",
    "/platform/plans",
    "/platform/restores",
    "/platform/activity",
  ].map(
    (path) => ({ path, as: "platform" as const }),
  ),
];
/** Both languages and both themes, without every combination. */
const looks = [
  { locale: "en", theme: "light" },
  { locale: "bn", theme: "dark" },
];

async function open(page: Page, path: string, width: number, locale = "en") {
  await page.setViewportSize({ width, height: 800 });
  await page
    .context()
    .addCookies([
      { name: "naba_locale", value: locale, url: test.info().project.use.baseURL! },
    ]);
  await page.goto(path);
}

/** Visible elements that stick out of the screen sideways. */
const findOverflow = (page: Page) =>
  page.evaluate(() => {
    const screen = document.documentElement.clientWidth;
    return [...document.querySelectorAll("body *")]
      .filter((element) => element.checkVisibility() && !element.closest(".sr-only, svg"))
      // Tabs and tables with many columns may scroll in their own box, the page itself may not.
      .filter((element) => !element.parentElement?.closest(".overflow-x-auto"))
      .filter((element) => {
        const box = element.getBoundingClientRect();
        return box.width > 1 && (box.right > screen + 1 || box.left < -1);
      })
      .map((element) => element.outerHTML.slice(0, 120));
  });

const findSmallTargets = (page: Page) =>
  page.locator("a:visible, button:visible, input:visible, select:visible, summary:visible").evaluateAll((items) =>
    items
      .filter((item) => !item.matches(".sr-only"))
      // A label around a checkbox is part of its target.
      .filter((item) => (item.closest("label") ?? item).getBoundingClientRect().height < 44)
      .map((item) => item.outerHTML.slice(0, 120)),
  );

for (const { path, as, firstOf, after = "" } of pages) {
  // Some pages look different for every role.
  const name = path + after + (as && as !== "admin" ? ` as ${as}` : "");
  test.describe(name, () => {
    test.use({ storageState: as && sessionFile(as) });

    for (const { locale, theme } of looks) {
      test(`fits every screen in ${locale}, ${theme}`, async ({ page, baseURL }) => {
        const errors: string[] = [];
        page.on("console", (message) => {
          if (message.type() === "error") errors.push(message.text());
        });
        page.on("pageerror", (error) => errors.push(error.message));

        await page.context().addCookies([{ name: "naba_theme", value: theme, url: baseURL! }]);
        const list = firstOf && (await page.request.get(`/api/v1${firstOf}?order=asc`));
        const id = list ? (await list.json()).data[0].id : "";
        await open(page, path + id + after, widths[0]!, locale);
        await expect(page.locator("html")).toHaveAttribute("lang", locale);
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        // The loading state has text for screen readers. An empty status line of a form has not.
        await expect(page.getByRole("status").locator(".sr-only")).toHaveCount(0);

        const picture = name.replaceAll(/[^\w-]+/g, "-");
        if (theme === "dark") await proof(page, `phone/pages${picture}`);
        for (const width of widths) {
          await page.setViewportSize({ width, height: 800 });
          expect(await findOverflow(page), `${width}px`).toEqual([]);
          const scrollsSideways = await page.evaluate(
            () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
          );
          expect(scrollsSideways, `${width}px`).toBe(false);
          if (width < 768) expect(await findSmallTargets(page), `${width}px`).toEqual([]);
        }
        expect(errors).toEqual([]);
      });
    }
  });
}

test.describe("large amounts", () => {
  test.use({ storageState: sessionFile("admin") });

  test("fit in tables with many columns, on every screen", async ({ page }) => {
    const item = await newItem(
      page,
      "FINISHED_GOOD",
      "Sample Waterproofing Chemical",
      { quantity: "10", unitCost: "9876543.21" },
      { dealerPrice: "12345678.90" },
    );
    const dealer = await newDealer(page, { openingBalance: "98765432.10" });
    const invoice = await sold(page, dealer.id, { item, quantity: "3" });
    const { order } = (await (await page.request.get(`/api/v1/invoices/${invoice.id}`)).json()).data;
    const name = encodeURIComponent(dealer.name);
    for (const path of [
      "/",
      `/orders/${order.id}`,
      `/invoices/${invoice.id}`,
      `/invoices?search=${name}`,
      `/payments/dues?search=${name}`,
      `/payments/dues?view=ages&search=${name}`,
      `/payments/dues/${dealer.id}/statement`,
      `/reports/sales?by=dealer&dealerId=${dealer.id}`,
      `/reports/invoices?dealerId=${dealer.id}`,
      `/reports/dues?dealerId=${dealer.id}`,
    ]) {
      await open(page, path, 320);
      await expect(page.getByRole("table").first()).toBeVisible();
      for (const width of [320, 640, 768, 1024, 1280]) {
        await page.setViewportSize({ width, height: 800 });
        expect(await findOverflow(page), `${path} at ${width}px`).toEqual([]);
      }
    }
  });
});

test.describe("dialogs", () => {
  test.use({ storageState: sessionFile("admin") });

  for (const [locale, theme] of [["en", "light"], ["bn", "dark"]] as const) {
    test(`fit the smallest phone in ${locale}, ${theme}`, async ({ page, baseURL }) => {
      await page.context().addCookies([{ name: "naba_theme", value: theme, url: baseURL! }]);
      await open(page, "/users", 320, locale);
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      await expect(page.getByRole("main").getByRole("button", { name: /Test factory/ })).toBeVisible();
      await proof(page, `phone/01-users-${locale}-${theme}`);
      const dialog = page.getByRole("dialog");
      const main = page.getByRole("main");

      await main.getByRole("button", { name: /Add user|ইউজার যোগ করুন/ }).click();
      await expect(dialog).toBeVisible();
      await proof(page, `phone/02-add-user-${locale}-${theme}`);
      expect(await findOverflow(page)).toEqual([]);
      expect(await findSmallTargets(page)).toEqual([]);
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();

      await main.getByRole("button", { name: /Test factory/ }).click();
      await expect(dialog).toBeVisible();
      await proof(page, `phone/03-edit-user-${locale}-${theme}`);
      expect(await findOverflow(page)).toEqual([]);
    });
  }
});

test.describe("menu and settings", () => {
  test.use({ storageState: sessionFile("admin") });

  test("the current tab is in sight on the smallest phone", async ({ page }) => {
    await open(page, "/settings/support", 320);
    await expect(page.getByRole("link", { name: "Support access" })).toBeInViewport({ ratio: 0.9 });
  });

  test("phone menu opens, navigates and closes", async ({ page }) => {
    await open(page, "/", 375);
    const drawer = page.getByRole("dialog");
    await expect(drawer).toBeHidden();

    await page.getByRole("button", { name: "Open menu" }).click();
    await expect(drawer).toBeVisible();
    await expect.poll(async () => (await drawer.boundingBox())?.x).toBe(0);
    await drawer.getByRole("button", { name: "Sales" }).click();
    await drawer.getByRole("link", { name: "Invoices" }).click();

    await expect(page).toHaveURL("/invoices");
    await expect(drawer).toBeHidden();
    await expect(page.getByRole("heading", { level: 1, name: "Invoices" })).toBeVisible();
  });

  test("an open phone menu does not block the page at desktop width", async ({ page }) => {
    await open(page, "/", 768);
    await page.getByRole("button", { name: "Open menu" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByRole("button", { name: "Collapse sidebar" }).click();
    await expect(page.getByRole("button", { name: "Expand sidebar" })).toBeVisible();
  });

  test("the account menu fits the smallest phone and holds language and theme", async ({ page }) => {
    await open(page, "/", 320);
    await page.getByRole("button", { name: /Account menu/ }).click();
    await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
    expect(await findOverflow(page)).toEqual([]);

    await page.getByRole("button", { name: "Switch to dark mode" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.getByRole("button", { name: "বাংলা" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "ড্যাশবোর্ড" })).toBeVisible();
  });

  test("the notifications fit the smallest phone, and lead to what they are about", async ({ page }) => {
    await open(page, "/products", 320);
    await page.getByRole("button", { name: /Notifications: / }).click();
    const list = page.locator("#notices");
    await expect(list.getByRole("link").first()).toBeVisible();
    await proof(page, "phone/04-notifications");
    expect(await findOverflow(page)).toEqual([]);
    expect(await findSmallTargets(page)).toEqual([]);
    await list.getByRole("link", { name: "Cheques waiting to clear" }).click();
    await expect(page).toHaveURL("/payments?status=PENDING_CLEARANCE");
    await expect(list).toBeHidden();
    await expect(page.getByRole("row").filter({ hasText: "Sample Traders" })).toBeVisible();
  });

  test("language, theme and sidebar choices survive a reload", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/");

    await page.getByRole("button", { name: "Switch to dark mode" }).click();
    await page.getByRole("button", { name: "Collapse sidebar" }).click();
    await page.getByRole("button", { name: "বাংলা" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "ড্যাশবোর্ড" })).toBeVisible();

    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("lang", "bn");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page.getByRole("button", { name: "সাইডবার বড় করুন" })).toBeVisible();
  });

  test("an unknown address shows the not found page", async ({ page }) => {
    const response = await page.goto("/no-such-page");
    expect(response?.status()).toBe(404);
    await expect(page.getByText("Page not found")).toBeVisible();
  });
});

import { expect, type Page, test } from "@playwright/test";
import { proof } from "./proof";
import { sessionFile } from "./users";

const widths = [320, 375, 768, 1024, 1440];
const pages = [
  { path: "/login", signedIn: false },
  { path: "/", signedIn: true },
  { path: "/orders", signedIn: true },
  { path: "/set-password", signedIn: false },
  { path: "/users", signedIn: true },
  { path: "/users/roles", signedIn: true },
  { path: "/users/roles/new", signedIn: true },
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

for (const { path, signedIn } of pages) {
  test.describe(path, () => {
    test.use({ storageState: signedIn ? sessionFile("admin") : undefined });

    for (const width of widths) {
      for (const locale of ["en", "bn"]) {
        test(`fits a ${width}px screen in ${locale}`, async ({ page }) => {
          const errors: string[] = [];
          page.on("console", (message) => {
            if (message.type() === "error") errors.push(message.text());
          });
          page.on("pageerror", (error) => errors.push(error.message));

          await open(page, path, width, locale);
          await expect(page.locator("html")).toHaveAttribute("lang", locale);
          await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
          await expect(page.getByRole("main").getByRole("status")).toHaveCount(0);

          expect(await findOverflow(page)).toEqual([]);
          const scrollsSideways = await page.evaluate(
            () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
          );
          expect(scrollsSideways).toBe(false);
          if (width < 768) expect(await findSmallTargets(page)).toEqual([]);
          expect(errors).toEqual([]);
        });
      }
    }
  });
}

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

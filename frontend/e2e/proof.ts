import type { Page } from "@playwright/test";

/** Saves a picture for the test report. Does nothing in a normal test run. */
export async function proof(page: Page, name: string) {
  const folder = process.env.PROOF_DIR;
  if (!folder) return;
  // Everything on the page has arrived, so no picture shows a half-loaded screen.
  await page.waitForLoadState("networkidle");
  await page.screenshot({ path: `${folder}/${name}.png`, animations: "disabled" });
}

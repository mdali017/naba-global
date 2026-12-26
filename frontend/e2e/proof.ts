import { expect, type Page } from "@playwright/test";

/** Saves a picture for the test report. Does nothing in a normal test run. */
export async function proof(page: Page, name: string) {
  const folder = process.env.PROOF_DIR;
  // PROOF_ONLY names the parts to take pictures of, such as "purchase,inventory".
  const only = process.env.PROOF_ONLY?.split(",");
  if (!folder || (only && !only.includes(name.split("/")[0]!))) return;
  // Everything on the page has arrived, so no picture shows a half-loaded screen.
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await page.screenshot({ path: `${folder}/${name}.png`, animations: "disabled" });
}

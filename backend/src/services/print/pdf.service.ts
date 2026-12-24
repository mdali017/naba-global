import type { Response } from "express";
import { type Browser, chromium } from "playwright-core";
import { env } from "../../config/env.js";
import { AppError } from "../../lib/errors.js";
import { logger } from "../../lib/logger.js";
import type { Html } from "./html.js";

const maxAtOnce = 3;
let browser: Promise<Browser> | undefined;
let running = 0;
const waiting: (() => void)[] = [];

/** One Chromium for all documents. It starts with the first one and again if it ever stops. */
function getBrowser() {
  browser ??= chromium
    .launch(env.CHROME_PATH ? { executablePath: env.CHROME_PATH } : { channel: "chrome" })
    .then((started) => {
      started.on("disconnected", () => {
        browser = undefined;
      });
      return started;
    })
    .catch((error: unknown) => {
      browser = undefined;
      logger.error({ err: error }, "Chromium could not be started. See CHROME_PATH in .env.example");
      throw new AppError(503, "PRINT_UNAVAILABLE", "Printing is not available on this server");
    });
  return browser;
}

export async function closePrinter() {
  const started = await browser?.catch(() => undefined);
  await started?.close();
}

async function takeTurn<T>(work: () => Promise<T>) {
  if (running >= maxAtOnce) await new Promise<void>((next) => waiting.push(next));
  running += 1;
  try {
    return await work();
  } finally {
    running -= 1;
    waiting.shift()?.();
  }
}

/** A4 pages. The document cannot run scripts or load anything from the network. */
export const renderPdf = (page: Html, { landscape = false } = {}) =>
  takeTurn(async () => {
    const context = await (await getBrowser()).newContext({ javaScriptEnabled: false, offline: true });
    try {
      const tab = await context.newPage();
      await tab.setContent(page.text, { waitUntil: "load", timeout: 15_000 });
      return await tab.pdf({
        format: "A4",
        landscape,
        printBackground: true,
        margin: { top: "14mm", bottom: "16mm", left: "13mm", right: "13mm" },
        displayHeaderFooter: true,
        headerTemplate: "<span></span>",
        footerTemplate:
          '<div style="width:100%;font-size:8px;text-align:center;color:#5b6773">' +
          '<span class="pageNumber"></span> / <span class="totalPages"></span></div>',
      });
    } finally {
      await context.close();
    }
  });

export function sendPdf(res: Response, name: string, content: Buffer) {
  res
    .set({
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${name.replace(/[^\w.-]+/g, "-")}.pdf"`,
      "Cache-Control": "no-store",
    })
    .send(content);
}

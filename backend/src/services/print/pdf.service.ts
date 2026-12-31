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
      // Decode any logo format (PNG, WebP, SVG, interlaced) and put light transparent logos on a navy badge.
      await tab
        .evaluate(async () => {
          const img = document.querySelector<HTMLImageElement>("img.company-logo");
          const wrap = img?.closest(".logo-wrap");
          if (!img || !wrap) return;
          await img.decode();
          if (!img.naturalWidth || !img.naturalHeight) return;
          const scale = Math.min(1, 256 / Math.max(img.naturalWidth, img.naturalHeight));
          const w = Math.max(1, Math.round(img.naturalWidth * scale));
          const h = Math.max(1, Math.round(img.naturalHeight * scale));
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          if (!ctx) return;
          ctx.drawImage(img, 0, 0, w, h);
          const { data } = ctx.getImageData(0, 0, w, h);
          let hasTransparency = false;
          let visibleWeight = 0;
          let lightWeight = 0;
          let lumWeighted = 0;
          for (let i = 0; i < data.length; i += 4) {
            const a = data[i + 3] ?? 255;
            if (a < 200) hasTransparency = true;
            if (a < 32) continue;
            const r = data[i] ?? 0;
            const g = data[i + 1] ?? 0;
            const b = data[i + 2] ?? 0;
            const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
            const weight = a / 255;
            visibleWeight += weight;
            lumWeighted += lum * weight;
            if (lum >= 165) lightWeight += weight;
          }
          if (
            hasTransparency &&
            visibleWeight > 0 &&
            (lumWeighted / visibleWeight >= 170 || lightWeight / visibleWeight >= 0.65)
          ) {
            wrap.classList.add("logo-dark");
          }
        })
        .catch((err: unknown) => {
          logger.warn({ err }, "Could not inspect company logo contrast for PDF");
        });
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

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { today } from "../../lib/dates.js";
import { prisma } from "../../lib/prisma.js";
import { findProfile } from "../../modules/settings/settings.repository.js";
import type { Language } from "../spreadsheet.service.js";
import { formatsFor } from "./format.js";
import { Html, html } from "./html.js";

const require = createRequire(import.meta.url);
const font = (family: string, file: string, weight: number, range: string) => {
  const content = readFileSync(require.resolve(`@fontsource/${file}`)).toString("base64");
  return (
    `@font-face{font-family:"${family}";font-weight:${weight};unicode-range:${range};` +
    `src:url(data:font/woff2;base64,${content}) format("woff2")}`
  );
};
// The dari and the taka sign are used with Bangla letters, but are not in the Bangla block itself.
const bangla = "U+0951-0952,U+0964-0965,U+0980-09FE,U+200C-200D,U+20B9,U+25CC";
const latin = "U+0000-00FF,U+2000-200B,U+200E-206F,U+2122,U+2212";

/** The fonts of the app, inside the page itself, so a server needs none of its own. */
const fonts = [400, 600]
  .flatMap((weight) => [
    font("Poppins", `poppins/files/poppins-latin-${weight}-normal.woff2`, weight, latin),
    font(
      "Noto Sans Bengali",
      `noto-sans-bengali/files/noto-sans-bengali-bengali-${weight}-normal.woff2`,
      weight,
      bangla,
    ),
  ])
  .join("");

const styles = `
*{box-sizing:border-box}
body{margin:0;color:#373737;font:400 10px/1.5 Poppins,"Noto Sans Bengali",sans-serif}
h1{margin:0;font-size:18px;font-weight:600;color:#03045e}
h2{margin:0 0 2px;font-size:10px;font-weight:600;color:#5b6773}
p{margin:0}
header{display:flex;justify-content:space-between;gap:24px;padding-bottom:10px;border-bottom:2px solid #03045e}
header img{max-height:52px;max-width:150px;margin-bottom:4px}
.logo-wrap{display:inline-block;margin-bottom:4px;line-height:0}
.logo-wrap img{max-height:52px;max-width:150px;margin:0;display:block}
.logo-wrap.logo-dark{margin-bottom:6px;padding:6px 10px;border-radius:6px;background:#03045e}
.logo-wrap.logo-dark img{max-height:40px;max-width:140px}
.company{font-size:14px;font-weight:600}
.muted{color:#5b6773}
.title{text-align:right}
.facts{display:grid;grid-template-columns:repeat(3,1fr);gap:10px 20px;margin:12px 0}
.facts p{white-space:pre-line;overflow-wrap:anywhere}
table{width:100%;border-collapse:collapse;margin:10px 0}
thead{display:table-header-group}
tr{break-inside:avoid}
th{padding:5px 6px;text-align:left;font-weight:600;background:#eef0f5;border:1px solid #cfd3db}
td{padding:5px 6px;vertical-align:top;border:1px solid #dfe2e8;overflow-wrap:anywhere}
.number{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.totals{width:46%;margin-left:auto;break-inside:avoid}
.totals td{border:0;border-bottom:1px solid #dfe2e8}
.strong td,.strong{font-weight:600}
.box{margin:10px 0;padding:8px 10px;border:1px solid #dfe2e8;break-inside:avoid}
.box p{white-space:pre-line}
.signatures{display:flex;justify-content:space-between;gap:40px;margin-top:56px;break-inside:avoid}
.signatures p{flex:1;padding-top:4px;border-top:1px solid #373737;text-align:center}
.foot{margin-top:18px;text-align:center;color:#5b6773;white-space:pre-line;break-inside:avoid}
`;

export type Fact = [label: string, value: Html | string | null | undefined];

/** Label and value pairs. Those without a value are left out. */
export const facts = (rows: Fact[]) =>
  html`<section class="facts">${rows
    .filter(([, value]) => value)
    .map(([label, value]) => html`<div><h2>${label}</h2><p>${value}</p></div>`)}</section>`;

export const signatures = (names: string[]) =>
  html`<section class="signatures">${names.map((name) => html`<p>${name}</p>`)}</section>`;

type Document = {
  title: string;
  number?: string;
  /** Shown below the number, such as the date. */
  lines?: string[];
  body: Html;
  /** Without the company at the top, for forms with a layout of their own. */
  isForm?: boolean;
};

/** Everything a printed document needs to know about the company and the language. */
export async function startPrint(companyId: string, language: Language) {
  const company = await findProfile(prisma, companyId);
  const logo = company.logoId
    ? await prisma.storedFile.findFirst({ where: { companyId, id: company.logoId } })
    : null;
  const say = <T>(en: T, bn: T) => (language === "bn" ? bn : en);
  const image = logo && `data:${logo.contentType};base64,${Buffer.from(logo.content).toString("base64")}`;
  const logoHtml = image
    ? html`<span class="logo-wrap"><img class="company-logo" src="${image}" alt=""></span>`
    : undefined;

  const page = ({ title, number, lines = [], body, isForm }: Document) => html`<!doctype html>
<html lang="${language}"><head><meta charset="utf-8"><title>${number ?? title}</title>
<style>${new Html(fonts + styles)}</style></head><body>
${
  !isForm &&
  html`<header>
  <div>${logoHtml}
    <p class="company">${company.name}</p>
    <p class="muted" style="white-space:pre-line">${company.address}</p>
    <p class="muted">${[company.phone, company.email, company.website].filter(Boolean).join(" · ")}</p>
    ${company.bin && html`<p class="muted">${say("BIN", "বিআইএন")}: ${company.bin}</p>`}
  </div>
  <div class="title"><h1>${title}</h1>
    ${number && html`<p class="strong">${number}</p>`}
    ${lines.map((line) => html`<p>${line}</p>`)}
  </div>
</header>`
}
${body}
${!isForm && company.documentFooter && html`<p class="foot">${company.documentFooter}</p>`}
</body></html>`;

  return { company, language, say, page, today: today(), ...formatsFor(language) };
}

export type Print = Awaited<ReturnType<typeof startPrint>>;

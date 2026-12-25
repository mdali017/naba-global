import { html } from "../../services/print/html.js";
import type { Print } from "../../services/print/layout.js";
import type { SheetColumn } from "../../services/spreadsheet.service.js";
import type { ColumnKind, Report, ReportColumn, ReportRow } from "./report.types.js";
import type { ReportQuery } from "./reports.schema.js";
import { inWords, type runReport } from "./reports.service.js";

type Result = Awaited<ReturnType<typeof runReport>>;
type Chosen = { label: string; value: string }[];

const numberKinds = ["count", "money", "quantity", "cost", "percent"] as const;
type NumberKind = (typeof numberKinds)[number];
const isNumber = (kind: ColumnKind = "text") => numberKinds.includes(kind as NumberKind);

/** A value of a report on paper. */
function show(column: ReportColumn, value: string | null | undefined, print: Print) {
  if (value === null || value === undefined) return "–";
  const { amount, quantity, percent, day, month, moment, language } = print;
  switch (column.kind) {
    case "money":
      return amount(value);
    case "quantity":
    case "cost":
    case "count":
      return quantity(value);
    case "percent":
      return percent(value);
    case "date":
      return day(value);
    case "month":
      return month(value);
    case "time":
      return moment(value);
    default:
      return inWords(column, value, language) ?? "–";
  }
}

const periodOf = ({ period }: Report, { from, to }: ReportQuery, print: Print) =>
  period === "now"
    ? `${print.say("As on", "যেদিনের অবস্থা")}: ${print.day(print.today)}`
    : `${print.day(from)} – ${print.day(to)}`;

/** Lines above a report: the days, what was chosen, the currency and when it was made. */
export function detailsOf(report: Report, query: ReportQuery, chosen: Chosen, print: Print) {
  return [
    periodOf(report, query, print),
    ...chosen.map(({ label, value }) => `${label}: ${value}`),
    `${print.say("Currency", "মুদ্রা")}: ${print.say("Taka (BDT)", "টাকা (BDT)")}`,
  ];
}

/** More columns than this need the wide side of the paper. */
export const isWide = ({ columns }: Result) => columns.length > 6;

export function printReport(
  report: Report,
  result: Result,
  query: ReportQuery,
  chosen: Chosen,
  print: Print,
) {
  const { say, language, moment } = print;
  const { columns, rows, totals } = result;
  const hasTotals = rows.length > 0 && Object.keys(totals).length > 0;
  const cell = (column: ReportColumn, value: string | null | undefined) =>
    html`<td class="${isNumber(column.kind) ? "number" : ""}">${show(column, value, print)}</td>`;
  const body = html`
${report.note && html`<p class="muted" style="margin-top:10px">${report.note[language]}</p>`}
<table style="font-size:${columns.length > 9 ? "8" : "9"}px"><thead><tr>
${columns.map(
  ({ header, kind }) => html`<th class="${isNumber(kind) ? "number" : ""}">${header[language]}</th>`,
)}
</tr></thead><tbody>
${rows.map(
  ({ values, strong }) =>
    html`<tr class="${strong ? "strong" : ""}">${columns.map((column) => cell(column, values[column.key]))}</tr>`,
)}
${
  hasTotals &&
  html`<tr class="strong">${columns.map((column, index) => {
    if (column.key in totals) return cell(column, totals[column.key]);
    return html`<td>${index === 0 && say("Total", "মোট")}</td>`;
  })}</tr>`
}
</tbody></table>
${rows.length === 0 && html`<p>${say("Nothing in this period.", "এই সময়ে কিছু নেই।")}</p>`}
<p class="muted">${say("Made on", "তৈরি")}: ${moment(new Date().toISOString())}</p>`;
  return print.page({
    title: report.title[language],
    lines: detailsOf(report, query, chosen, print),
    body,
  });
}

/** The columns of a report for Excel, where amounts stay numbers that can be added up. */
export const sheetColumns = ({ columns }: Result): SheetColumn<ReportRow["values"]>[] =>
  columns.map(({ key, header, width, kind }) => ({
    header,
    width,
    format: isNumber(kind) ? (kind as NumberKind) : undefined,
    value: (row) => row[key],
  }));

/** The rows for Excel, with codes, months and times in words. */
export const sheetRows = ({ columns, rows }: Result, print: Print) =>
  rows.map(({ values }): ReportRow["values"] =>
    Object.fromEntries(
      columns.map((column) => {
        const value = values[column.key] ?? null;
        const asIs = value === null || isNumber(column.kind) || column.kind === "date";
        return [column.key, asIs ? value : show(column, value, print)];
      }),
    ),
  );

/** The sums below the columns, with a word in front of them. */
export const totalsRow = ({ columns, totals }: Result, print: Print): ReportRow["values"] => ({
  ...totals,
  ...(columns[0] && !(columns[0].key in totals) && { [columns[0].key]: print.say("Total", "মোট") }),
});

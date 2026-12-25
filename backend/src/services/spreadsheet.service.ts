import ExcelJS from "exceljs";
import type { Response } from "express";
import { AppError } from "../lib/errors.js";

export type Language = "en" | "bn";
type Text = Record<Language, string>;

export type SheetColumn<Row> = {
  header: Text;
  width?: number;
  /** Amounts and quantities, given as decimal text, become real numbers in Excel. */
  format?: keyof typeof numberFormats;
  value: (row: Row) => string | null | undefined;
};

const numberFormats = {
  money: "#,##0.00",
  quantity: "#,##0.####",
  cost: "#,##0.00####",
  count: "#,##0",
  percent: "0.##",
};

/** Text that looks like a formula could run commands when someone opens the file. */
const safeText = (text: string) => (/^[=+\-@\t\r]/.test(text) ? `'${text}` : text);
const plainText = (text: string) => text.replace(/^'(?=[=+\-@])/, "").trim();

type Export<Row> = {
  company: string;
  title: Text;
  language: Language;
  /** More lines below the title, such as the days and filters of a report. */
  details?: string[];
  columns: SheetColumn<Row>[];
  rows: Row[];
  /** Sums, as a last row. */
  totals?: Row;
};

export async function buildWorkbook<Row>(input: Export<Row>) {
  const { company, title, language, details = [], columns, rows, totals } = input;
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(title[language].slice(0, 31));
  const madeAt = new Intl.DateTimeFormat(language === "bn" ? "bn-BD" : "en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Dhaka",
  }).format(new Date());

  sheet.addRow([safeText(company)]).font = { bold: true, size: 14 };
  sheet.addRow([title[language]]).font = { bold: true };
  for (const line of details) sheet.addRow([safeText(line)]);
  sheet.addRow([madeAt]);
  sheet.addRow([]);
  sheet.addRow(columns.map((column) => column.header[language])).font = { bold: true };
  const addValues = (row: Row) =>
    sheet.addRow(
      columns.map((column) => {
        const value = column.value(row);
        if (value === null || value === undefined || value === "") return null;
        return column.format ? Number(value) : safeText(value);
      }),
    );
  for (const row of rows) addValues(row);
  if (totals) addValues(totals).font = { bold: true };
  columns.forEach((column, index) => {
    const target = sheet.getColumn(index + 1);
    target.width = column.width ?? 18;
    if (column.format) target.numFmt = numberFormats[column.format];
  });
  sheet.views = [{ state: "frozen", ySplit: 5 + details.length }];
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

export type ImportColumn = { key: string; header: Text; required?: boolean; example: string };

/** An empty sheet with one example row, ready to be filled in. */
export async function buildTemplate(columns: ImportColumn[], language: Language) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Import");
  sheet.addRow(columns.map(({ header, required }) => header[language] + (required ? " *" : "")));
  sheet.getRow(1).font = { bold: true };
  sheet.addRow(columns.map((column) => column.example));
  columns.forEach((_, index) => {
    // As text, so Excel keeps leading zeros of codes and phone numbers.
    Object.assign(sheet.getColumn(index + 1), { width: 22, numFmt: "@" });
  });
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  // 15 digits is all that Excel itself keeps. More would only show rounding noise.
  if (typeof value === "number") return String(Number(value.toPrecision(15)));
  if (typeof value !== "object") return plainText(String(value));
  if ("richText" in value) return plainText(value.richText.map((part) => part.text).join(""));
  if ("result" in value) return cellText(value.result as ExcelJS.CellValue);
  if ("text" in value) return cellText(value.text as ExcelJS.CellValue);
  return "";
}

/** Size of a zip file once unpacked, as its own index says. */
function unpackedSize(content: Buffer) {
  const entry = Buffer.from("PK\x01\x02", "latin1");
  let total = 0;
  let at = content.indexOf(entry);
  while (at >= 0 && at + 28 <= content.length) {
    total += content.readUInt32LE(at + 24);
    at = content.indexOf(entry, at + 4);
  }
  return total;
}

const maxUnpacked = 60 * 1024 * 1024;
const maxRows = 2000;
const normal = (text: string) => text.replace(/\*/g, "").trim().toLowerCase();

export type SheetRow = { number: number; values: Record<string, string> };

/** Reads a filled-in template. Headers are found by name in either language, in any order. */
export async function readSheet(content: unknown, columns: ImportColumn[]): Promise<SheetRow[]> {
  const unreadable = () =>
    new AppError(422, "FILE_NOT_READABLE", "Use the Excel template and keep its headings");
  if (!Buffer.isBuffer(content) || content.length === 0) throw unreadable();
  // A small file can be made to unpack into gigabytes.
  if (unpackedSize(content) > maxUnpacked) throw unreadable();

  const workbook = new ExcelJS.Workbook();
  try {
    // ExcelJS has its own, older Buffer type.
    await workbook.xlsx.load(content as unknown as ExcelJS.Buffer);
  } catch {
    throw unreadable();
  }
  const sheet = workbook.worksheets[0];
  if (!sheet) throw unreadable();

  const positions = new Map<string, number>();
  sheet.getRow(1).eachCell((cell, position) => {
    const name = normal(cellText(cell.value));
    const column = columns.find(
      ({ key, header }) => [key, header.en, header.bn].map(normal).includes(name),
    );
    if (column) positions.set(column.key, position);
  });
  if (columns.some((column) => column.required && !positions.has(column.key))) throw unreadable();

  const rows: SheetRow[] = [];
  sheet.eachRow((row, number) => {
    if (number === 1) return;
    const values = Object.fromEntries(
      columns.map(({ key }) => {
        const position = positions.get(key);
        return [key, position ? cellText(row.getCell(position).value) : ""];
      }),
    );
    if (Object.values(values).some(Boolean)) rows.push({ number, values });
  });
  if (rows.length > maxRows) {
    throw new AppError(422, "TOO_MANY_ROWS", `At most ${maxRows} rows at a time`);
  }
  return rows;
}

export function sendWorkbook(res: Response, name: string, content: Buffer) {
  res
    .set({
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${name}.xlsx"`,
      "Cache-Control": "no-store",
    })
    .send(content);
}

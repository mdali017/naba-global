import type { Locale } from "./preferences";

/** en-IN gives English digits with lakh grouping: 12,34,567.50 */
const intlLocales: Record<Locale, string> = { en: "en-IN", bn: "bn-BD" };

/** The API sends decimals as strings; Intl formats them without losing precision. */
export type AmountText = `${number}`;
export type Decimal = number | AmountText;

export function createFormatters(locale: Locale) {
  const tag = intlLocales[locale];
  const timeZone = "Asia/Dhaka";

  const money = new Intl.NumberFormat(tag, {
    style: "currency",
    currency: "BDT",
    currencyDisplay: "narrowSymbol",
  });
  const number = new Intl.NumberFormat(tag, { maximumFractionDigits: 4 });
  const compact = new Intl.NumberFormat(tag, { notation: "compact" });
  const date = new Intl.DateTimeFormat(tag, {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone,
  });
  const dateTime = new Intl.DateTimeFormat(tag, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  });
  const monthName = new Intl.DateTimeFormat(tag, { month: "long", timeZone });
  const month = new Intl.DateTimeFormat(tag, { month: "short", timeZone });
  const monthYear = new Intl.DateTimeFormat(tag, { month: "short", year: "numeric", timeZone });

  return {
    /** Exact amount for documents and tables: ৳12,34,567.50 */
    money: (value: Decimal) => money.format(value),
    number: (value: Decimal) => number.format(value),
    /** Short form for chart axes: 12L, 2.5Cr */
    compact: (value: number) => compact.format(value),
    date: (iso: string) => date.format(new Date(iso)),
    dateTime: (iso: string) => dateTime.format(new Date(iso)),
    /** Full name of month 1 to 12. */
    monthName: (month: number) => monthName.format(Date.UTC(2000, month - 1, 15)),
    month: (iso: string) => month.format(new Date(iso)),
    /** A month such as 2026-12. */
    monthYear: (value: string) => monthYear.format(new Date(`${value}-15`)),
  };
}

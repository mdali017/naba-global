import type { Language } from "../spreadsheet.service.js";

const locales: Record<Language, string> = { en: "en-IN", bn: "bn-BD" };

/** Amounts and dates on paper, with lakh grouping like everywhere else in the app. */
export function formatsFor(language: Language) {
  const locale = locales[language];
  const amount = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const price = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 6,
  });
  const quantity = new Intl.NumberFormat(locale, { maximumFractionDigits: 4 });
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" });
  const time = new Intl.DateTimeFormat(locale, { timeStyle: "short", timeZone: "Asia/Dhaka" });
  const month = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" });
  const moment = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Dhaka",
  });
  // Decimal text is formatted as it is, without going through a JavaScript number.
  const text = (value: string) => value as `${number}`;
  return {
    amount: (value: string) => amount.format(text(value)),
    money: (value: string) => `৳${amount.format(text(value))}`,
    /** What one unit costs. Not rounded, so quantity times price is the amount next to it. */
    price: (value: string) => price.format(text(value)),
    quantity: (value: string) => quantity.format(text(value)),
    percent: (value: string) => `${quantity.format(text(value))}%`,
    count: (value: number) => quantity.format(value),
    day: (value: string) => date.format(new Date(`${value}T00:00:00Z`)),
    /** The month of a day such as 2026-12-01. */
    month: (value: string) => month.format(new Date(`${value.slice(0, 10)}T00:00:00Z`)),
    /** A moment in time, on the clock of Bangladesh. */
    moment: (value: string) => moment.format(new Date(value)),
    time: (value: Date) => time.format(value),
  };
}

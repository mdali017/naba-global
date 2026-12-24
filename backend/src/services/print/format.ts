import type { Language } from "../spreadsheet.service.js";

const locales: Record<Language, string> = { en: "en-IN", bn: "bn-BD" };

/** Amounts and dates on paper, with lakh grouping like everywhere else in the app. */
export function formatsFor(language: Language) {
  const locale = locales[language];
  const amount = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const quantity = new Intl.NumberFormat(locale, { maximumFractionDigits: 4 });
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" });
  const time = new Intl.DateTimeFormat(locale, { timeStyle: "short", timeZone: "Asia/Dhaka" });
  // Decimal text is formatted as it is, without going through a JavaScript number.
  const text = (value: string) => value as `${number}`;
  return {
    amount: (value: string) => amount.format(text(value)),
    money: (value: string) => `৳${amount.format(text(value))}`,
    quantity: (value: string) => quantity.format(text(value)),
    percent: (value: string) => `${quantity.format(text(value))}%`,
    count: (value: number) => quantity.format(value),
    day: (value: string) => date.format(new Date(`${value}T00:00:00Z`)),
    time: (value: Date) => time.format(value),
  };
}

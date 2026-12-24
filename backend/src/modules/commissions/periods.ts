import { addDays } from "../../lib/dates.js";

const firstOfMonth = (year: number, month: number) =>
  new Date(Date.UTC(year, month - 1, 1)).toISOString().slice(0, 10);

/** First and last day of the month or financial year that a day is in. */
export function periodOf(date: string, period: "MONTH" | "YEAR", yearStartsIn: number) {
  const [year, month] = date.split("-").map(Number) as [number, number];
  if (period === "MONTH") {
    return { from: firstOfMonth(year, month), to: addDays(firstOfMonth(year, month + 1), -1) };
  }
  const start = month >= yearStartsIn ? year : year - 1;
  return {
    from: firstOfMonth(start, yearStartsIn),
    to: addDays(firstOfMonth(start + 1, yearStartsIn), -1),
  };
}

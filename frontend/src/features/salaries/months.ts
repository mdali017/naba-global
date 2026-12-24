import { today } from "@/lib/dates";
import { useFormatters } from "@/lib/use-formatters";

/** The last two years as choices. Not every browser has a field for months. */
export function useMonthOptions(saved?: string) {
  const { monthYear } = useFormatters();
  const [year = 0, month = 0] = today().split("-").map(Number);
  const months = Array.from({ length: 24 }, (_, back) =>
    new Date(Date.UTC(year, month - 1 - back, 1)).toISOString().slice(0, 7),
  );
  if (saved && !months.includes(saved)) months.push(saved);
  return months.map((value) => ({ value, label: monthYear(value) }));
}

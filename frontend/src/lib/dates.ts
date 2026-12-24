/** Today in Bangladesh, such as 2026-12-31, for date fields. */
export const today = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date());

/** Another day, counted in the calendar and not in hours. */
export const addDays = (date: string, days: number) => {
  const start = new Date(`${date || today()}T00:00:00Z`);
  return new Date(start.getTime() + days * 86_400_000).toISOString().slice(0, 10);
};

/** Today in Bangladesh, such as 2026-12-31, for date fields. */
export const today = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date());

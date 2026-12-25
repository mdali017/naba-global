/** Bangladesh is six hours ahead of UTC all year. */
const offset = "+06:00";
const day = 24 * 60 * 60_000;

/** Today in Bangladesh, such as 2026-12-31. */
export const today = () => new Date(Date.now() + 6 * 60 * 60_000).toISOString().slice(0, 10);

export const addDays = (date: string, days: number) =>
  new Date(toDate(date).getTime() + days * day).toISOString().slice(0, 10);

/** A calendar day for a DATE column, and back. */
export const toDate = (date: string) => new Date(`${date}T00:00:00Z`);
export const fromDate = (date: Date) => date.toISOString().slice(0, 10);

/** First moment of a day in Bangladesh. */
export const startOfDay = (date: string) => new Date(`${date}T00:00:00.000${offset}`);

/** First moment after that day, for "before" comparisons. */
export const endOfDay = (date: string) => new Date(startOfDay(date).getTime() + day);

/** A moment on the clock of Bangladesh, such as 2026-12-31 02:05, for texts that are stored. */
export const momentText = (moment: Date) =>
  new Date(moment.getTime() + 6 * 60 * 60_000).toISOString().slice(0, 16).replace("T", " ");

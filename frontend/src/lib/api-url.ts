/** Server only. Read on each call, so one build works in every environment. */
export const apiUrl = () => process.env.API_URL ?? "http://localhost:4000";

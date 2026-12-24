import { cookies } from "next/headers";
import { cache } from "react";
import { parsePreferences } from "./preferences";

export const getPreferences = cache(async () => {
  const store = await cookies();
  return parsePreferences((name) => store.get(name)?.value);
});

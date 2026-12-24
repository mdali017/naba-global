import { useLocale } from "next-intl";
import { useMemo } from "react";
import { createFormatters } from "./formatters";

/** Works in both server and client components. */
export function useFormatters() {
  const locale = useLocale();
  return useMemo(() => createFormatters(locale), [locale]);
}

import { useTranslations } from "next-intl";
import type en from "@/messages/en.json";
import { ApiError } from "./api-client";
import type { AmountText } from "./formatters";
import { useFormatters } from "./use-formatters";

type KnownCode = keyof typeof en.ApiErrors;

/** Every detail a text can mention, so none is missing when the API leaves one out. */
const noDetails = {
  difference: "–",
  item: "–",
  available: "–",
  remaining: "–",
  lastMovement: "–",
  open: "–",
  rows: "–",
  max: "–",
  company: "–",
};

export function useApiErrorText() {
  const t = useTranslations("ApiErrors");
  const format = useFormatters();

  function show(value: unknown) {
    const text = String(value);
    if (/^-?\d+(\.\d+)?$/.test(text)) return format.number(text as AmountText);
    return /^\d{4}-\d\d-\d\d$/.test(text) ? format.date(text) : text;
  }

  return (error: unknown) => {
    const code = error instanceof ApiError ? error.code : "INTERNAL_ERROR";
    if (!t.has(code as KnownCode)) return t("INTERNAL_ERROR");
    const details = error instanceof ApiError ? error.details : {};
    const shown = Object.fromEntries(
      Object.entries(details ?? {}).map(([name, value]) => [name, show(value)]),
    );
    return t(code as KnownCode, { ...noDetails, ...shown });
  };
}

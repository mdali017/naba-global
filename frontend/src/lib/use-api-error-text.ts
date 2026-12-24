import { useTranslations } from "next-intl";
import type en from "@/messages/en.json";
import { ApiError } from "./api-client";

type KnownCode = keyof typeof en.ApiErrors;

export function useApiErrorText() {
  const t = useTranslations("ApiErrors");
  return (error: unknown) => {
    const code = error instanceof ApiError ? error.code : "INTERNAL_ERROR";
    return t.has(code as KnownCode) ? t(code as KnownCode) : t("INTERNAL_ERROR");
  };
}

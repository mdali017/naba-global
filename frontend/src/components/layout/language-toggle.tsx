"use client";

import clsx from "clsx";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useTransition } from "react";
import { type Locale, savePreference } from "@/lib/preferences";

const options: { locale: Locale; label: string }[] = [
  { locale: "en", label: "EN" },
  { locale: "bn", label: "বাংলা" },
];

export function LanguageToggle() {
  const t = useTranslations("App");
  const active = useLocale();
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function choose(locale: Locale) {
    if (locale === active) return;
    savePreference("locale", locale);
    startTransition(() => router.refresh());
  }

  return (
    <div
      role="group"
      aria-label={t("language")}
      aria-busy={pending}
      className="flex rounded-lg border border-border p-0.5"
    >
      {options.map((option) => (
        <button
          key={option.locale}
          type="button"
          lang={option.locale}
          aria-pressed={option.locale === active}
          onClick={() => choose(option.locale)}
          className={clsx(
            "min-h-11 min-w-11 rounded-md px-2 sm:px-2.5 text-sm font-medium transition-colors lg:min-h-8",
            option.locale === active
              ? "bg-primary text-on-primary"
              : "text-muted hover:bg-surface-hover",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

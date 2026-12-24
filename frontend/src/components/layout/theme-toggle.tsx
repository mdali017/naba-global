"use client";

import { Moon, Sun } from "lucide-react";
import { useTranslations } from "next-intl";
import type { Theme } from "@/lib/preferences";

export function ThemeToggle({ theme, onToggle }: { theme: Theme; onToggle: () => void }) {
  const t = useTranslations("App");
  const Icon = theme === "dark" ? Sun : Moon;
  const label = t(theme === "dark" ? "useLightTheme" : "useDarkTheme");

  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={label}
      title={label}
      className="grid size-11 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-hover hover:text-text"
    >
      <Icon aria-hidden className="size-5" />
    </button>
  );
}

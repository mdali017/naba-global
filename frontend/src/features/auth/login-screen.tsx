"use client";

import { useTranslations } from "next-intl";
import { Brand } from "@/components/layout/brand";
import { LanguageToggle } from "@/components/layout/language-toggle";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import type { Theme } from "@/lib/preferences";
import { useTheme } from "@/lib/use-theme";
import { LoginForm } from "./login-form";

export function LoginScreen({ next, initialTheme }: { next: string; initialTheme: Theme }) {
  const t = useTranslations("Login");
  const appT = useTranslations("App");
  const [theme, toggleTheme] = useTheme(initialTheme);

  return (
    <div className="flex min-h-dvh flex-col p-4 sm:p-6">
      <div className="flex items-center justify-end gap-2">
        <LanguageToggle />
        <ThemeToggle theme={theme} onToggle={toggleTheme} />
      </div>
      <main className="flex flex-1 items-center justify-center py-8">
        <div className="w-full max-w-sm rounded-xl border border-border bg-surface p-5 sm:p-8">
          <Brand />
          <h1 className="mt-6 text-2xl font-semibold">{t("title")}</h1>
          <p className="mt-1 mb-6 text-sm text-muted">{appT("description")}</p>
          <LoginForm next={next} />
        </div>
      </main>
    </div>
  );
}

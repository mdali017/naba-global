import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { AuthScreen } from "@/features/auth/auth-screen";
import { LoginForm } from "@/features/auth/login-form";
import { getPreferences } from "@/lib/preferences-server";
import { safePath } from "@/lib/safe-path";
import { getSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Login");
  return { title: t("title") };
}

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const next = safePath((await searchParams).next);
  // If the API is down, still show the form: signing in will explain the problem.
  if (await getSession().catch(() => null)) redirect(next);

  const t = await getTranslations("Login");
  return (
    <AuthScreen title={t("title")} initialTheme={(await getPreferences()).theme}>
      <LoginForm next={next} />
    </AuthScreen>
  );
}

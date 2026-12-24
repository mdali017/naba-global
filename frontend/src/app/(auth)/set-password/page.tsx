import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AuthScreen } from "@/features/auth/auth-screen";
import { SetPasswordForm } from "@/features/auth/set-password-form";
import { getPreferences } from "@/lib/preferences-server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Password");
  return { title: t("setTitle") };
}

export default async function SetPasswordPage() {
  const t = await getTranslations("Password");
  return (
    <AuthScreen title={t("setTitle")} initialTheme={(await getPreferences()).theme}>
      <SetPasswordForm />
    </AuthScreen>
  );
}

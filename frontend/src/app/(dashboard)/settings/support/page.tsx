import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { SupportPage } from "@/features/settings/support-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Settings");
  return { title: t("supportTab") };
}

export default async function Page() {
  const { permissions } = await requireSession();
  if (!permissions.includes("settings.create")) {
    return <NoAccess title={(await getTranslations("Settings"))("supportTab")} />;
  }
  return <SupportPage />;
}

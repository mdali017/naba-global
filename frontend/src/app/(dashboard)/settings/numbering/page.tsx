import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { NumberingPage } from "@/features/settings/numbering-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Settings");
  return { title: t("numberingTab") };
}

export default async function Page() {
  const { permissions } = await requireSession();
  if (!permissions.includes("settings.view")) {
    return <NoAccess title={(await getTranslations("Settings"))("numberingTab")} />;
  }
  return <NumberingPage />;
}

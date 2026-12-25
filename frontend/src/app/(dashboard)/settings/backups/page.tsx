import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { BackupsPage } from "@/features/backups/backups-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Backups");
  return { title: t("title") };
}

export default async function Page() {
  const { permissions } = await requireSession();
  if (!permissions.includes("settings.view")) {
    return <NoAccess title={(await getTranslations("Backups"))("title")} />;
  }
  return <BackupsPage />;
}

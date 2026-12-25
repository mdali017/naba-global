import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { BackupPage } from "@/features/backups/backup-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Backups");
  return { title: t("backup") };
}

export default async function Page({ params }: PageProps<"/settings/backups/[id]">) {
  const { permissions } = await requireSession();
  if (!permissions.includes("settings.view")) {
    return <NoAccess title={(await getTranslations("Backups"))("backup")} />;
  }
  return <BackupPage id={(await params).id} />;
}

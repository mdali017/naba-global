import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { EntriesPage } from "@/features/accounts/entries-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Nav");
  return { title: t("accounts") };
}

export default async function Page() {
  const { permissions } = await requireSession();
  if (!permissions.includes("accounts.view")) {
    return <NoAccess title={(await getTranslations("Nav"))("accounts")} />;
  }
  return <EntriesPage />;
}

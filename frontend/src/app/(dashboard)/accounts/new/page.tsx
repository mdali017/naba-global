import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { NewEntryPage } from "@/features/accounts/entry-form";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Accounts");
  return { title: t("add") };
}

export default async function Page() {
  const { permissions } = await requireSession();
  if (!permissions.includes("accounts.create")) {
    return <NoAccess title={(await getTranslations("Accounts"))("add")} />;
  }
  return <NewEntryPage />;
}

import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { EntryPage } from "@/features/accounts/entry-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Accounts");
  return { title: t("entry") };
}

export default async function Page({ params }: PageProps<"/accounts/[id]">) {
  const { permissions } = await requireSession();
  if (!permissions.includes("accounts.view")) {
    return <NoAccess title={(await getTranslations("Accounts"))("entry")} />;
  }
  return <EntryPage id={(await params).id} />;
}

import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { EditEntryPage } from "@/features/accounts/entry-form";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Accounts");
  return { title: t("entry") };
}

export default async function Page({ params }: PageProps<"/accounts/[id]/edit">) {
  const { permissions } = await requireSession();
  if (!permissions.includes("accounts.create")) {
    return <NoAccess title={(await getTranslations("Accounts"))("entry")} />;
  }
  return <EditEntryPage id={(await params).id} />;
}

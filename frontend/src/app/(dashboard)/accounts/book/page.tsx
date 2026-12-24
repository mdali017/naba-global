import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { BookPage } from "@/features/accounts/book-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Accounts");
  return { title: t("bookTab") };
}

export default async function Page() {
  const { permissions } = await requireSession();
  if (!permissions.includes("accounts.view")) {
    return <NoAccess title={(await getTranslations("Accounts"))("bookTab")} />;
  }
  return <BookPage />;
}

import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { UsersPage } from "@/features/users/users-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Nav");
  return { title: t("users") };
}

export default async function Page() {
  const { permissions } = await requireSession();
  if (!permissions.includes("users.view")) {
    return <NoAccess title={(await getTranslations("Nav"))("users")} />;
  }
  return <UsersPage />;
}

import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { RolesPage } from "@/features/users/roles-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Users");
  return { title: t("rolesTab") };
}

export default async function Page() {
  const { permissions } = await requireSession();
  if (!permissions.includes("users.view")) {
    return <NoAccess title={(await getTranslations("Users"))("rolesTab")} />;
  }
  return <RolesPage />;
}

import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { NewRolePage } from "@/features/users/role-editor";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("RolePages");
  return { title: t("addRole") };
}

export default async function Page() {
  const { permissions } = await requireSession();
  if (!permissions.includes("users.create")) {
    return <NoAccess title={(await getTranslations("RolePages"))("addRole")} />;
  }
  return <NewRolePage />;
}

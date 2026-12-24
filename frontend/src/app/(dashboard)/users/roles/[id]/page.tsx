import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { EditRolePage } from "@/features/users/role-editor";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("RolePages");
  return { title: t("role") };
}

export default async function Page({ params }: PageProps<"/users/roles/[id]">) {
  const { permissions } = await requireSession();
  if (!permissions.includes("users.view")) {
    return <NoAccess title={(await getTranslations("RolePages"))("role")} />;
  }
  return <EditRolePage id={(await params).id} />;
}

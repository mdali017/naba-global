import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { EditProductionPage } from "@/features/production/production-form";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Production");
  return { title: t("production") };
}

export default async function Page({ params }: PageProps<"/production/[id]/edit">) {
  const { permissions } = await requireSession();
  if (!permissions.includes("production.create")) {
    return <NoAccess title={(await getTranslations("Production"))("production")} />;
  }
  return <EditProductionPage id={(await params).id} />;
}

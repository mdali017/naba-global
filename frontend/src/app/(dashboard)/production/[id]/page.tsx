import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { ProductionPage } from "@/features/production/production-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Production");
  return { title: t("production") };
}

export default async function Page({ params }: PageProps<"/production/[id]">) {
  const { permissions } = await requireSession();
  if (!permissions.includes("production.view")) {
    return <NoAccess title={(await getTranslations("Production"))("production")} />;
  }
  return <ProductionPage id={(await params).id} />;
}

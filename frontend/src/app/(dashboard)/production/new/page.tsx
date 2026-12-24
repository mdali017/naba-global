import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { NewProductionPage } from "@/features/production/production-form";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Production");
  return { title: t("add") };
}

export default async function Page() {
  const { permissions } = await requireSession();
  if (!permissions.includes("production.create")) {
    return <NoAccess title={(await getTranslations("Production"))("add")} />;
  }
  return <NewProductionPage />;
}

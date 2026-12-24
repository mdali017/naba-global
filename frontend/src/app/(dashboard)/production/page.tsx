import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { ProductionsPage } from "@/features/production/productions-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Nav");
  return { title: t("production") };
}

export default async function Page() {
  const { permissions } = await requireSession();
  if (!permissions.includes("production.view")) {
    return <NoAccess title={(await getTranslations("Nav"))("production")} />;
  }
  return <ProductionsPage />;
}

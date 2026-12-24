import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { CommissionsPage } from "@/features/commissions/commissions-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Pricing");
  return { title: t("commissionsTab") };
}

export default async function Page() {
  const { permissions } = await requireSession();
  if (!permissions.includes("pricingRules.view")) {
    return <NoAccess title={(await getTranslations("Pricing"))("commissionsTab")} />;
  }
  return <CommissionsPage />;
}

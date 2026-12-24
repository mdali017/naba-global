import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { DiscountsPage } from "@/features/pricing/discounts-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Pricing");
  return { title: t("discountsTab") };
}

export default async function Page() {
  const { permissions } = await requireSession();
  if (!permissions.includes("pricingRules.view")) {
    return <NoAccess title={(await getTranslations("Pricing"))("discountsTab")} />;
  }
  return <DiscountsPage />;
}

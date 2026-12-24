import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { PricingPage } from "@/features/pricing/pricing-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Nav");
  return { title: t("pricingRules") };
}

export default async function Page() {
  const { permissions } = await requireSession();
  if (!permissions.includes("pricingRules.view")) {
    return <NoAccess title={(await getTranslations("Nav"))("pricingRules")} />;
  }
  return <PricingPage />;
}

import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { CommissionPage } from "@/features/commissions/commission-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Commissions");
  return { title: t("commission") };
}

export default async function Page({ params }: PageProps<"/pricing-rules/commissions/[id]">) {
  const { permissions } = await requireSession();
  if (!permissions.includes("pricingRules.view")) {
    return <NoAccess title={(await getTranslations("Commissions"))("commission")} />;
  }
  return <CommissionPage id={(await params).id} />;
}

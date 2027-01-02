import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { NetProfitPage } from "@/features/finance-reports/net-profit-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Nav");
  return { title: t("netProfit") };
}

export default async function Page() {
  const { permissions } = await requireSession();
  if (
    !permissions.includes("reports.view") ||
    !permissions.includes("accounts.view") ||
    !permissions.includes("profit.view")
  ) {
    return <NoAccess title={(await getTranslations("Nav"))("netProfit")} />;
  }
  return <NetProfitPage />;
}

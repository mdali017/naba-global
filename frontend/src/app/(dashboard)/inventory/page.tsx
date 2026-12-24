import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { StockPage } from "@/features/inventory/stock-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Nav");
  return { title: t("inventory") };
}

export default async function Page() {
  const { permissions } = await requireSession();
  if (!permissions.includes("inventory.view")) {
    return <NoAccess title={(await getTranslations("Nav"))("inventory")} />;
  }
  return <StockPage />;
}

import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { StockCardPage } from "@/features/inventory/stock-card-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Inventory");
  return { title: t("card") };
}

export default async function Page({ params }: PageProps<"/inventory/[id]">) {
  const { permissions } = await requireSession();
  if (!permissions.includes("inventory.view")) {
    return <NoAccess title={(await getTranslations("Inventory"))("card")} />;
  }
  return <StockCardPage id={(await params).id} />;
}

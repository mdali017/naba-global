import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { ReturnsPage } from "@/features/purchase-returns/returns-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("GoodsReceipts");
  return { title: t("returnsTab") };
}

export default async function Page() {
  const { permissions } = await requireSession();
  if (!permissions.includes("goodsReceipts.view")) {
    return <NoAccess title={(await getTranslations("GoodsReceipts"))("returnsTab")} />;
  }
  return <ReturnsPage />;
}

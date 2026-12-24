import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { ReturnPage } from "@/features/purchase-returns/return-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("GoodsReceipts");
  return { title: t("purchaseReturn") };
}

export default async function Page({ params }: PageProps<"/goods-receipts/returns/[id]">) {
  const { permissions } = await requireSession();
  if (!permissions.includes("goodsReceipts.view")) {
    return <NoAccess title={(await getTranslations("GoodsReceipts"))("purchaseReturn")} />;
  }
  return <ReturnPage id={(await params).id} />;
}

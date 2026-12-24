import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { ReceiptPage } from "@/features/goods-receipts/receipt-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("GoodsReceipts");
  return { title: t("receipt") };
}

export default async function Page({ params }: PageProps<"/goods-receipts/[id]">) {
  const { permissions } = await requireSession();
  if (!permissions.includes("goodsReceipts.view")) {
    return <NoAccess title={(await getTranslations("GoodsReceipts"))("receipt")} />;
  }
  return <ReceiptPage id={(await params).id} />;
}

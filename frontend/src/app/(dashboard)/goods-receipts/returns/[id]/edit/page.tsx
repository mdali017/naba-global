import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { EditReturnPage } from "@/features/purchase-returns/return-form";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("GoodsReceipts");
  return { title: t("purchaseReturn") };
}

export default async function Page({ params }: PageProps<"/goods-receipts/returns/[id]/edit">) {
  const { permissions } = await requireSession();
  if (!permissions.includes("goodsReceipts.create")) {
    return <NoAccess title={(await getTranslations("GoodsReceipts"))("purchaseReturn")} />;
  }
  return <EditReturnPage id={(await params).id} />;
}

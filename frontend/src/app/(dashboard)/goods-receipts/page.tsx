import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { ReceiptsPage } from "@/features/goods-receipts/receipts-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Nav");
  return { title: t("goodsReceipts") };
}

export default async function Page() {
  const { permissions } = await requireSession();
  if (!permissions.includes("goodsReceipts.view")) {
    return <NoAccess title={(await getTranslations("Nav"))("goodsReceipts")} />;
  }
  return <ReceiptsPage />;
}

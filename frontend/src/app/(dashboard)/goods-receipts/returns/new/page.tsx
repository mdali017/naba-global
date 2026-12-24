import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { NewReturnPage } from "@/features/purchase-returns/return-form";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("GoodsReceipts");
  return { title: t("addReturn") };
}

export default async function Page() {
  const { permissions } = await requireSession();
  if (!permissions.includes("goodsReceipts.create")) {
    return <NoAccess title={(await getTranslations("GoodsReceipts"))("addReturn")} />;
  }
  return <NewReturnPage />;
}

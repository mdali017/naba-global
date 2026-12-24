import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { NewOrderPage } from "@/features/purchase-orders/order-form";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("PurchaseOrders");
  return { title: t("add") };
}

export default async function Page() {
  const { permissions } = await requireSession();
  if (!permissions.includes("purchaseOrders.create")) {
    return <NoAccess title={(await getTranslations("PurchaseOrders"))("add")} />;
  }
  return <NewOrderPage />;
}

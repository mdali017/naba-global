import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { OrdersPage } from "@/features/purchase-orders/orders-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Nav");
  return { title: t("purchaseOrders") };
}

export default async function Page() {
  const { permissions } = await requireSession();
  if (!permissions.includes("purchaseOrders.view")) {
    return <NoAccess title={(await getTranslations("Nav"))("purchaseOrders")} />;
  }
  return <OrdersPage />;
}

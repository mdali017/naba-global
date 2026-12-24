import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { OrderPage } from "@/features/purchase-orders/order-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("PurchaseOrders");
  return { title: t("order") };
}

export default async function Page({ params }: PageProps<"/purchase-orders/[id]">) {
  const { permissions } = await requireSession();
  if (!permissions.includes("purchaseOrders.view")) {
    return <NoAccess title={(await getTranslations("PurchaseOrders"))("order")} />;
  }
  return <OrderPage id={(await params).id} />;
}

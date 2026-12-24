import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { OrdersPage } from "@/features/orders/orders-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Nav");
  return { title: t("orders") };
}

export default async function Page() {
  const { permissions } = await requireSession();
  if (!permissions.includes("orders.view")) {
    return <NoAccess title={(await getTranslations("Nav"))("orders")} />;
  }
  return <OrdersPage />;
}

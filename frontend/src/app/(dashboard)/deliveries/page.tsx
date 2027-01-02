import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { DeliveriesPage } from "@/features/deliveries/deliveries-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const { permissions } = await requireSession();
  const t = await getTranslations("Nav");
  return { title: permissions.includes("orders.view") ? t("completeOrders") : t("deliveries") };
}

export default async function Page() {
  const { permissions } = await requireSession();
  if (!permissions.includes("deliveries.view")) {
    return <NoAccess title={(await getTranslations("Nav"))("deliveries")} />;
  }
  return <DeliveriesPage />;
}

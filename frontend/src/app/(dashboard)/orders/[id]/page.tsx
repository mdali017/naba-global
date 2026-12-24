import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { OrderPage } from "@/features/orders/order-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Orders");
  return { title: t("order") };
}

export default async function Page({ params }: PageProps<"/orders/[id]">) {
  const { permissions } = await requireSession();
  if (!permissions.includes("orders.view")) {
    return <NoAccess title={(await getTranslations("Orders"))("order")} />;
  }
  return <OrderPage id={(await params).id} />;
}

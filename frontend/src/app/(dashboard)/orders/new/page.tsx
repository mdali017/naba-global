import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { NewOrderPage } from "@/features/orders/order-form";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Orders");
  return { title: t("add") };
}

export default async function Page() {
  const { permissions } = await requireSession();
  if (!permissions.includes("orders.create")) {
    return <NoAccess title={(await getTranslations("Orders"))("add")} />;
  }
  return <NewOrderPage />;
}

import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { EditOrderPage } from "@/features/orders/order-form";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Orders");
  return { title: t("order") };
}

export default async function Page({ params }: PageProps<"/orders/[id]/edit">) {
  const { permissions } = await requireSession();
  if (!permissions.includes("orders.create")) {
    return <NoAccess title={(await getTranslations("Orders"))("order")} />;
  }
  return <EditOrderPage id={(await params).id} />;
}

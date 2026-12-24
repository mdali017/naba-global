import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { DeliveryPage } from "@/features/deliveries/delivery-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Deliveries");
  return { title: t("delivery") };
}

export default async function Page({ params }: PageProps<"/deliveries/[id]">) {
  const { permissions } = await requireSession();
  if (!permissions.includes("deliveries.view")) {
    return <NoAccess title={(await getTranslations("Deliveries"))("delivery")} />;
  }
  return <DeliveryPage id={(await params).id} />;
}

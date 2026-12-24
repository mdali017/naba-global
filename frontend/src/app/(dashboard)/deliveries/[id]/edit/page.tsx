import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { EditDeliveryPage } from "@/features/deliveries/delivery-form";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Deliveries");
  return { title: t("delivery") };
}

export default async function Page({ params }: PageProps<"/deliveries/[id]/edit">) {
  const { permissions } = await requireSession();
  if (!permissions.includes("deliveries.create")) {
    return <NoAccess title={(await getTranslations("Deliveries"))("delivery")} />;
  }
  return <EditDeliveryPage id={(await params).id} />;
}

import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { EditAdjustmentPage } from "@/features/inventory/adjustment-form";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Inventory");
  return { title: t("adjustment") };
}

export default async function Page({ params }: PageProps<"/inventory/adjustments/[id]/edit">) {
  const { permissions } = await requireSession();
  if (!permissions.includes("inventory.create")) {
    return <NoAccess title={(await getTranslations("Inventory"))("adjustment")} />;
  }
  return <EditAdjustmentPage id={(await params).id} />;
}

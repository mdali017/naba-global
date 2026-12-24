import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { AdjustmentPage } from "@/features/inventory/adjustment-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Inventory");
  return { title: t("adjustment") };
}

export default async function Page({ params }: PageProps<"/inventory/adjustments/[id]">) {
  const { permissions } = await requireSession();
  if (!permissions.includes("inventory.view")) {
    return <NoAccess title={(await getTranslations("Inventory"))("adjustment")} />;
  }
  return <AdjustmentPage id={(await params).id} />;
}

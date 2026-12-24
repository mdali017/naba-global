import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { AdjustmentsPage } from "@/features/inventory/adjustments-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Inventory");
  return { title: t("adjustmentsTab") };
}

export default async function Page() {
  const { permissions } = await requireSession();
  if (!permissions.includes("inventory.view")) {
    return <NoAccess title={(await getTranslations("Inventory"))("adjustmentsTab")} />;
  }
  return <AdjustmentsPage />;
}

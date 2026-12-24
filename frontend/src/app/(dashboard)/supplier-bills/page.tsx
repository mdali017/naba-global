import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { BillsPage } from "@/features/supplier-bills/bills-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Nav");
  return { title: t("supplierBills") };
}

export default async function Page() {
  const { permissions } = await requireSession();
  if (!permissions.includes("supplierBills.view")) {
    return <NoAccess title={(await getTranslations("Nav"))("supplierBills")} />;
  }
  return <BillsPage />;
}

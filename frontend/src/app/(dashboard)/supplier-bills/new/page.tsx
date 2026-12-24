import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { NewBillPage } from "@/features/supplier-bills/bill-form";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("SupplierBills");
  return { title: t("add") };
}

export default async function Page() {
  const { permissions } = await requireSession();
  if (!permissions.includes("supplierBills.create")) {
    return <NoAccess title={(await getTranslations("SupplierBills"))("add")} />;
  }
  return <NewBillPage />;
}

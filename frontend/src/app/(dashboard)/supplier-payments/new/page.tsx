import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { NewPaymentPage } from "@/features/supplier-payments/payment-form";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("SupplierPayments");
  return { title: t("add") };
}

export default async function Page() {
  const { permissions } = await requireSession();
  if (!permissions.includes("supplierPayments.create")) {
    return <NoAccess title={(await getTranslations("SupplierPayments"))("add")} />;
  }
  return <NewPaymentPage />;
}

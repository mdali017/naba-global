import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { EditPaymentPage } from "@/features/supplier-payments/payment-form";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("SupplierPayments");
  return { title: t("payment") };
}

export default async function Page({ params }: PageProps<"/supplier-payments/[id]/edit">) {
  const { permissions } = await requireSession();
  if (!permissions.includes("supplierPayments.create")) {
    return <NoAccess title={(await getTranslations("SupplierPayments"))("payment")} />;
  }
  return <EditPaymentPage id={(await params).id} />;
}

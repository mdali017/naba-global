import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { PaymentPage } from "@/features/supplier-payments/payment-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("SupplierPayments");
  return { title: t("payment") };
}

export default async function Page({ params }: PageProps<"/supplier-payments/[id]">) {
  const { permissions } = await requireSession();
  if (!permissions.includes("supplierPayments.view")) {
    return <NoAccess title={(await getTranslations("SupplierPayments"))("payment")} />;
  }
  return <PaymentPage id={(await params).id} />;
}

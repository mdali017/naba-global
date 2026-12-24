import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { EditBillPage } from "@/features/supplier-bills/bill-form";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("SupplierBills");
  return { title: t("bill") };
}

export default async function Page({ params }: PageProps<"/supplier-bills/[id]/edit">) {
  const { permissions } = await requireSession();
  if (!permissions.includes("supplierBills.create")) {
    return <NoAccess title={(await getTranslations("SupplierBills"))("bill")} />;
  }
  return <EditBillPage id={(await params).id} />;
}

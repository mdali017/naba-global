import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { NewSupplierPage } from "@/features/suppliers/supplier-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Suppliers");
  return { title: t("add") };
}

export default async function Page() {
  const { permissions } = await requireSession();
  if (!permissions.includes("suppliers.create")) {
    return <NoAccess title={(await getTranslations("Suppliers"))("add")} />;
  }
  return <NewSupplierPage />;
}

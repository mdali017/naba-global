import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { SupplierPage } from "@/features/suppliers/supplier-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Suppliers");
  return { title: t("supplier") };
}

export default async function Page({ params }: PageProps<"/suppliers/[id]">) {
  const { permissions } = await requireSession();
  if (!permissions.includes("suppliers.view")) {
    return <NoAccess title={(await getTranslations("Suppliers"))("supplier")} />;
  }
  return <SupplierPage id={(await params).id} />;
}

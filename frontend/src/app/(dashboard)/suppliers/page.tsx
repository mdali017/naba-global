import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { SuppliersPage } from "@/features/suppliers/suppliers-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Nav");
  return { title: t("suppliers") };
}

export default async function Page() {
  const { permissions } = await requireSession();
  if (!permissions.includes("suppliers.view")) {
    return <NoAccess title={(await getTranslations("Nav"))("suppliers")} />;
  }
  return <SuppliersPage />;
}

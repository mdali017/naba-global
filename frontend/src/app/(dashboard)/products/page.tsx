import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { ProductsPage } from "@/features/products/products-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Nav");
  return { title: t("products") };
}

export default async function Page() {
  const { permissions } = await requireSession();
  if (!permissions.includes("products.view")) {
    return <NoAccess title={(await getTranslations("Nav"))("products")} />;
  }
  return <ProductsPage />;
}

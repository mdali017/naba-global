import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { ProductPage } from "@/features/products/product-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Products");
  return { title: t("product") };
}

export default async function Page({ params }: PageProps<"/products/[id]">) {
  const { permissions } = await requireSession();
  if (!permissions.includes("products.view")) {
    return <NoAccess title={(await getTranslations("Products"))("product")} />;
  }
  return <ProductPage id={(await params).id} />;
}

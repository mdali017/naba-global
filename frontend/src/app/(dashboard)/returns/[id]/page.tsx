import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { ReturnPage } from "@/features/sales-returns/return-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("SalesReturns");
  return { title: t("return") };
}

export default async function Page({ params }: PageProps<"/returns/[id]">) {
  const { permissions } = await requireSession();
  if (!permissions.includes("returns.view")) {
    return <NoAccess title={(await getTranslations("SalesReturns"))("return")} />;
  }
  return <ReturnPage id={(await params).id} />;
}

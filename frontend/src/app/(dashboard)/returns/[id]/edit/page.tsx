import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { EditReturnPage } from "@/features/sales-returns/return-form";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("SalesReturns");
  return { title: t("return") };
}

export default async function Page({ params }: PageProps<"/returns/[id]/edit">) {
  const { permissions } = await requireSession();
  if (!permissions.includes("returns.create")) {
    return <NoAccess title={(await getTranslations("SalesReturns"))("return")} />;
  }
  return <EditReturnPage id={(await params).id} />;
}

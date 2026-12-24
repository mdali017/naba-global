import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { ReturnsPage } from "@/features/sales-returns/returns-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Nav");
  return { title: t("returns") };
}

export default async function Page() {
  const { permissions } = await requireSession();
  if (!permissions.includes("returns.view")) {
    return <NoAccess title={(await getTranslations("Nav"))("returns")} />;
  }
  return <ReturnsPage />;
}

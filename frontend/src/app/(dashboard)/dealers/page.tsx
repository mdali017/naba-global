import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { DealersPage } from "@/features/dealers/dealers-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Nav");
  return { title: t("dealers") };
}

export default async function Page() {
  const { permissions } = await requireSession();
  if (!permissions.includes("dealers.view")) {
    return <NoAccess title={(await getTranslations("Nav"))("dealers")} />;
  }
  return <DealersPage />;
}

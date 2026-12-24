import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { NewDealerPage } from "@/features/dealers/dealer-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Dealers");
  return { title: t("add") };
}

export default async function Page() {
  const { permissions } = await requireSession();
  if (!permissions.includes("dealers.create")) {
    return <NoAccess title={(await getTranslations("Dealers"))("add")} />;
  }
  return <NewDealerPage />;
}

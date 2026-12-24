import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { DuesPage } from "@/features/dues/dues-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Payments");
  return { title: t("duesTab") };
}

export default async function Page() {
  const { permissions } = await requireSession();
  if (!permissions.includes("payments.view")) {
    return <NoAccess title={(await getTranslations("Payments"))("duesTab")} />;
  }
  return <DuesPage />;
}

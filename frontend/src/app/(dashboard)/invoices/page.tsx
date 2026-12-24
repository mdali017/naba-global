import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { InvoicesPage } from "@/features/invoices/invoices-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Nav");
  return { title: t("invoices") };
}

export default async function Page() {
  const { permissions } = await requireSession();
  if (!permissions.includes("invoices.view")) {
    return <NoAccess title={(await getTranslations("Nav"))("invoices")} />;
  }
  return <InvoicesPage />;
}

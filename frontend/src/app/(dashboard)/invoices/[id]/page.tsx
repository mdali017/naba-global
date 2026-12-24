import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { InvoicePage } from "@/features/invoices/invoice-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Invoices");
  return { title: t("invoice") };
}

export default async function Page({ params }: PageProps<"/invoices/[id]">) {
  const { permissions } = await requireSession();
  if (!permissions.includes("invoices.view")) {
    return <NoAccess title={(await getTranslations("Invoices"))("invoice")} />;
  }
  return <InvoicePage id={(await params).id} />;
}

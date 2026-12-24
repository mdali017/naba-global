import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { PaymentsPage } from "@/features/payments/payments-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Nav");
  return { title: t("payments") };
}

export default async function Page() {
  const { permissions } = await requireSession();
  if (!permissions.includes("payments.view")) {
    return <NoAccess title={(await getTranslations("Nav"))("payments")} />;
  }
  return <PaymentsPage />;
}

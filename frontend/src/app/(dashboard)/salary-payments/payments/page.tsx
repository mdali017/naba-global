import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { PayoutsPage } from "@/features/salaries/payouts-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Salaries");
  return { title: t("payoutsTab") };
}

export default async function Page() {
  const { permissions } = await requireSession();
  if (!permissions.includes("salaryPayments.view")) {
    return <NoAccess title={(await getTranslations("Salaries"))("payoutsTab")} />;
  }
  return <PayoutsPage />;
}

import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { PayoutPage } from "@/features/salaries/payout-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Salaries");
  return { title: t("payment") };
}

export default async function Page({ params }: PageProps<"/salary-payments/payments/[id]">) {
  const { permissions } = await requireSession();
  if (!permissions.includes("salaryPayments.view")) {
    return <NoAccess title={(await getTranslations("Salaries"))("payment")} />;
  }
  return <PayoutPage id={(await params).id} />;
}

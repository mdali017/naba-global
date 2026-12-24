import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { SalariesPage } from "@/features/salaries/salaries-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Nav");
  return { title: t("salaryPayments") };
}

export default async function Page() {
  const { permissions } = await requireSession();
  if (!permissions.includes("salaryPayments.view")) {
    return <NoAccess title={(await getTranslations("Nav"))("salaryPayments")} />;
  }
  return <SalariesPage />;
}

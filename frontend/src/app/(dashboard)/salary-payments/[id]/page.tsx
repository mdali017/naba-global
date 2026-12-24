import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { SalaryPage } from "@/features/salaries/salary-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Salaries");
  return { title: t("salary") };
}

export default async function Page({ params }: PageProps<"/salary-payments/[id]">) {
  const { permissions } = await requireSession();
  if (!permissions.includes("salaryPayments.view")) {
    return <NoAccess title={(await getTranslations("Salaries"))("salary")} />;
  }
  return <SalaryPage id={(await params).id} />;
}

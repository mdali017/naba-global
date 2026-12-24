import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { EditSalaryPage } from "@/features/salaries/salary-form";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Salaries");
  return { title: t("salary") };
}

export default async function Page({ params }: PageProps<"/salary-payments/[id]/edit">) {
  const { permissions } = await requireSession();
  if (!permissions.includes("salaryPayments.create")) {
    return <NoAccess title={(await getTranslations("Salaries"))("salary")} />;
  }
  return <EditSalaryPage id={(await params).id} />;
}

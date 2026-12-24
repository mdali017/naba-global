import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { EmployeesPage } from "@/features/employees/employees-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Nav");
  return { title: t("employees") };
}

export default async function Page() {
  const { permissions } = await requireSession();
  if (!permissions.includes("employees.view")) {
    return <NoAccess title={(await getTranslations("Nav"))("employees")} />;
  }
  return <EmployeesPage />;
}

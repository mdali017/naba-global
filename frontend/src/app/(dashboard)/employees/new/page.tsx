import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { NewEmployeePage } from "@/features/employees/employee-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Employees");
  return { title: t("add") };
}

export default async function Page() {
  const { permissions } = await requireSession();
  if (!permissions.includes("employees.create")) {
    return <NoAccess title={(await getTranslations("Employees"))("add")} />;
  }
  return <NewEmployeePage />;
}

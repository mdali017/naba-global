import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { EmployeePage } from "@/features/employees/employee-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Employees");
  return { title: t("employee") };
}

export default async function Page({ params }: PageProps<"/employees/[id]">) {
  const { permissions } = await requireSession();
  if (!permissions.includes("employees.view")) {
    return <NoAccess title={(await getTranslations("Employees"))("employee")} />;
  }
  return <EmployeePage id={(await params).id} />;
}

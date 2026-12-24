import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { NewAdvancePage } from "@/features/salaries/advance-form";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Salaries");
  return { title: t("giveAdvance") };
}

export default async function Page() {
  const { permissions } = await requireSession();
  if (!permissions.includes("salaryPayments.post")) {
    return <NoAccess title={(await getTranslations("Salaries"))("giveAdvance")} />;
  }
  return <NewAdvancePage />;
}

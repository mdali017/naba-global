import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { ReportPage } from "@/features/reports/report-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Nav");
  return { title: t("reports") };
}

export default async function Page({ params }: PageProps<"/reports/[key]">) {
  const { permissions } = await requireSession();
  if (!permissions.includes("reports.view")) {
    return <NoAccess title={(await getTranslations("Nav"))("reports")} />;
  }
  return <ReportPage id={encodeURIComponent((await params).key)} />;
}

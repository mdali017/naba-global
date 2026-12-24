import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { DashboardPage } from "@/features/dashboard/dashboard-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Dashboard");
  return { title: t("title") };
}

export default async function Page() {
  const { permissions } = await requireSession();
  return <DashboardPage permissions={permissions} />;
}

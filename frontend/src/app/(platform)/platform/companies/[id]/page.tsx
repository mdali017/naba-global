import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { CompanyPage } from "@/features/platform/company-page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Platform");
  return { title: t("company") };
}

export default async function Page({ params }: PageProps<"/platform/companies/[id]">) {
  return <CompanyPage id={(await params).id} />;
}

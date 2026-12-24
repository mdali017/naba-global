import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NewCompanyPage } from "@/features/platform/company-page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Platform");
  return { title: t("addCompany") };
}

export default function Page() {
  return <NewCompanyPage />;
}

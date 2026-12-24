import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { CompaniesPage } from "@/features/platform/companies-page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Nav");
  return { title: t("companies") };
}

export default function Page() {
  return <CompaniesPage />;
}

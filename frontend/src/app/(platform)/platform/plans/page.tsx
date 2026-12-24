import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PlansPage } from "@/features/platform/plans-page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Nav");
  return { title: t("plans") };
}

export default function Page() {
  return <PlansPage />;
}

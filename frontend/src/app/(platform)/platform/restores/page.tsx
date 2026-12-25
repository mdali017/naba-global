import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { RestoresPage } from "@/features/platform/restores-page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Nav");
  return { title: t("restores") };
}

export default function Page() {
  return <RestoresPage />;
}

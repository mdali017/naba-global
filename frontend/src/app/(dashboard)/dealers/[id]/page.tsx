import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { DealerPage } from "@/features/dealers/dealer-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Dealers");
  return { title: t("dealer") };
}

export default async function Page({ params }: PageProps<"/dealers/[id]">) {
  const { permissions } = await requireSession();
  if (!permissions.includes("dealers.view")) {
    return <NoAccess title={(await getTranslations("Dealers"))("dealer")} />;
  }
  return <DealerPage id={(await params).id} />;
}

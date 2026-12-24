import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { DealerDuesPage } from "@/features/dues/dealer-dues-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Dues");
  return { title: t("account") };
}

export default async function Page({ params }: PageProps<"/payments/dues/[id]">) {
  const { permissions } = await requireSession();
  if (!permissions.includes("payments.view")) {
    return <NoAccess title={(await getTranslations("Dues"))("account")} />;
  }
  return <DealerDuesPage id={(await params).id} />;
}

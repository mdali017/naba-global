import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { StatementPage } from "@/features/dues/statement-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Dues");
  return { title: t("statement") };
}

export default async function Page({ params }: PageProps<"/payments/dues/[id]/statement">) {
  const { permissions } = await requireSession();
  if (!permissions.includes("payments.view")) {
    return <NoAccess title={(await getTranslations("Dues"))("statement")} />;
  }
  return <StatementPage id={(await params).id} />;
}

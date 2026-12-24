import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { RefundPage } from "@/features/refunds/refund-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Refunds");
  return { title: t("refund") };
}

export default async function Page({ params }: PageProps<"/payments/refunds/[id]">) {
  const { permissions } = await requireSession();
  if (!permissions.includes("payments.view")) {
    return <NoAccess title={(await getTranslations("Refunds"))("refund")} />;
  }
  return <RefundPage id={(await params).id} />;
}

import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { EditRefundPage } from "@/features/refunds/refund-form";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Refunds");
  return { title: t("refund") };
}

export default async function Page({ params }: PageProps<"/payments/refunds/[id]/edit">) {
  const { permissions } = await requireSession();
  if (!permissions.includes("payments.post")) {
    return <NoAccess title={(await getTranslations("Refunds"))("refund")} />;
  }
  return <EditRefundPage id={(await params).id} />;
}

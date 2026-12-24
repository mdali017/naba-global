import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { PaymentPage } from "@/features/payments/payment-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Payments");
  return { title: t("payment") };
}

export default async function Page({ params }: PageProps<"/payments/[id]">) {
  const { permissions } = await requireSession();
  if (!permissions.includes("payments.view")) {
    return <NoAccess title={(await getTranslations("Payments"))("payment")} />;
  }
  return <PaymentPage id={(await params).id} />;
}

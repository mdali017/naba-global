import { useTranslations } from "next-intl";
import { SectionTabs } from "@/components/shared/section-tabs";

export function PaymentsTabs() {
  const t = useTranslations("Payments");
  const navT = useTranslations("Nav");
  return (
    <SectionTabs
      label={navT("payments")}
      tabs={[
        { label: t("paymentsTab"), href: "/payments" },
        { label: t("duesTab"), href: "/payments/dues" },
        { label: t("refundsTab"), href: "/payments/refunds" },
      ]}
    />
  );
}

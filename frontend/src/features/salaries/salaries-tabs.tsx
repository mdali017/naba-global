import { useTranslations } from "next-intl";
import { SectionTabs } from "@/components/shared/section-tabs";

export function SalariesTabs() {
  const t = useTranslations("Salaries");
  const navT = useTranslations("Nav");
  return (
    <SectionTabs
      label={navT("salaryPayments")}
      tabs={[
        { label: t("salariesTab"), href: "/salary-payments" },
        { label: t("payoutsTab"), href: "/salary-payments/payments" },
      ]}
    />
  );
}

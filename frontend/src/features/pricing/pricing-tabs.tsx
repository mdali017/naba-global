import { useTranslations } from "next-intl";
import { SectionTabs } from "@/components/shared/section-tabs";

export function PricingTabs() {
  const t = useTranslations("Pricing");
  const navT = useTranslations("Nav");
  return (
    <SectionTabs
      label={navT("pricingRules")}
      tabs={[
        { label: t("settingsTab"), href: "/pricing-rules" },
        { label: t("discountsTab"), href: "/pricing-rules/discounts" },
        { label: t("commissionRulesTab"), href: "/pricing-rules/commission-rules" },
        { label: t("commissionsTab"), href: "/pricing-rules/commissions" },
      ]}
    />
  );
}

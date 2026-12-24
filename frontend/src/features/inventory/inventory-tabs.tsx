import { useTranslations } from "next-intl";
import { SectionTabs } from "@/components/shared/section-tabs";

export function InventoryTabs() {
  const t = useTranslations("Inventory");
  const navT = useTranslations("Nav");
  return (
    <SectionTabs
      label={navT("inventory")}
      tabs={[
        { label: t("stockTab"), href: "/inventory" },
        { label: t("adjustmentsTab"), href: "/inventory/adjustments" },
      ]}
    />
  );
}

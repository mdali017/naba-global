import { useTranslations } from "next-intl";
import { SectionTabs } from "@/components/shared/section-tabs";

export function AccountsTabs() {
  const t = useTranslations("Accounts");
  const navT = useTranslations("Nav");
  return (
    <SectionTabs
      label={navT("accounts")}
      tabs={[
        { label: t("entriesTab"), href: "/accounts" },
        { label: t("bookTab"), href: "/accounts/book" },
        { label: t("chartTab"), href: "/accounts/chart" },
        { label: t("journalsTab"), href: "/accounts/journals" },
        { label: t("closingTab"), href: "/accounts/closing" },
      ]}
    />
  );
}

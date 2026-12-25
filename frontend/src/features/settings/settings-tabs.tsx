import { useTranslations } from "next-intl";
import { SectionTabs } from "@/components/shared/section-tabs";
import { useSession } from "@/lib/session-context";

export function SettingsTabs() {
  const t = useTranslations("Settings");
  const navT = useTranslations("Nav");
  const mayChange = useSession().permissions.includes("settings.create");
  return (
    <SectionTabs
      label={navT("settings")}
      tabs={[
        { label: t("companyTab"), href: "/settings" },
        { label: t("numberingTab"), href: "/settings/numbering" },
        { label: t("listsTab"), href: "/settings/lists" },
        { label: t("moneyTab"), href: "/settings/money-accounts" },
        { label: t("modulesTab"), href: "/settings/modules" },
        { label: t("backupsTab"), href: "/settings/backups" },
        ...(mayChange ? [{ label: t("supportTab"), href: "/settings/support" }] : []),
      ]}
    />
  );
}

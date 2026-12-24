import { useTranslations } from "next-intl";
import { SectionTabs } from "@/components/shared/section-tabs";

export function UsersTabs() {
  const t = useTranslations("Users");
  const navT = useTranslations("Nav");
  return (
    <SectionTabs
      label={navT("users")}
      tabs={[
        { label: t("usersTab"), href: "/users" },
        { label: t("rolesTab"), href: "/users/roles" },
      ]}
    />
  );
}

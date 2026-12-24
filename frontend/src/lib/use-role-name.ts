import { useTranslations } from "next-intl";

/** Built-in roles are translated. Custom roles show the name the company gave them. */
export function useRoleName() {
  const t = useTranslations("Roles");
  return (name: string, systemKey: string | null) => {
    const key = systemKey as Parameters<typeof t.has>[0] | null;
    return key && t.has(key) ? t(key) : name;
  };
}

import { useTranslations } from "next-intl";

/** "user.create" in words. An action without a translation shows its code. */
export function useActionName() {
  const t = useTranslations("AuditActions");
  return (action: string) => (t.has(action as "user.create") ? t(action as "user.create") : action);
}

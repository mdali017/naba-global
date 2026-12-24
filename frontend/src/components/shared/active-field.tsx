import { useTranslations } from "next-intl";
import { Checkbox } from "@/components/ui/checkbox";

/** Read it with form.has("isActive"). New records are always active, so they do not show it. */
export function ActiveField({ active, hint }: { active: boolean; hint?: string }) {
  const t = useTranslations("Common");
  return (
    <div>
      <Checkbox label={t("active")} name="isActive" defaultChecked={active} />
      <p className="text-sm text-muted">{hint ?? t("activeHint")}</p>
    </div>
  );
}

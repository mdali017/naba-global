import { useTranslations } from "next-intl";
import { TextLink } from "@/components/shared/text-link";

/** Says that rules on a page do nothing yet, and where to switch them on. */
export function SwitchedOff({ text }: { text: string }) {
  const t = useTranslations("Pricing");
  return (
    <p className="mb-4 rounded-xl border border-border bg-warning-soft p-4 text-sm text-warning">
      {text} <TextLink href="/pricing-rules">{t("settingsTab")}</TextLink>
    </p>
  );
}

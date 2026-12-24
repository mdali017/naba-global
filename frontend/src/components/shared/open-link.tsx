import { useTranslations } from "next-intl";
import { ButtonLink } from "@/components/ui/button";

/** The button at the end of a table row that opens the record. */
export function OpenLink({ href, name }: { href: string; name: string }) {
  const t = useTranslations("Common");
  return (
    <ButtonLink variant="secondary" href={href} aria-label={t("openRecord", { name })}>
      {t("open")}
    </ButtonLink>
  );
}

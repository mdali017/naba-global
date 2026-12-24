import { useTranslations } from "next-intl";

/** Text mark until the client supplies the logo file. */
export function Brand({ compact = false }: { compact?: boolean }) {
  const t = useTranslations("App");

  return (
    <span className="flex items-center gap-3 whitespace-nowrap">
      <span
        aria-hidden
        className="grid size-9 shrink-0 place-items-center rounded-lg border border-sidebar-border bg-sidebar-hover text-lg font-semibold text-sidebar-text"
      >
        N
      </span>
      <span className={compact ? "sr-only" : "font-semibold"}>{t("name")}</span>
    </span>
  );
}

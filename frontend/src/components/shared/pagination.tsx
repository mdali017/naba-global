import { ChevronLeft, ChevronRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import type { Page } from "@/lib/api-client";
import { useFormatters } from "@/lib/use-formatters";

type PaginationProps = { data: Page<unknown>; onPage: (page: number) => void };

export function Pagination({ data, onPage }: PaginationProps) {
  const t = useTranslations("List");
  const format = useFormatters();
  const { page, pageSize, total, rows } = data;
  const from = (page - 1) * pageSize + 1;
  const lastPage = Math.max(1, Math.ceil(total / pageSize));

  if (total === 0) return null;

  return (
    <nav
      aria-label={t("pages")}
      className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4"
    >
      <p className="text-sm text-muted">
        {t("range", {
          from: format.number(rows.length ? from : 0),
          to: format.number(rows.length ? from + rows.length - 1 : 0),
          total: format.number(total),
        })}
      </p>
      <div className="flex items-center gap-2">
        <Button
          variant="secondary"
          disabled={page <= 1}
          // Back to a page that exists, also when rows were removed in the meantime.
          onClick={() => onPage(Math.min(page - 1, lastPage))}
        >
          <ChevronLeft aria-hidden className="size-4" />
          {t("previous")}
        </Button>
        <span className="numeric min-w-12 text-center text-sm text-muted">
          {format.number(page)} / {format.number(lastPage)}
        </span>
        <Button variant="secondary" disabled={page >= lastPage} onClick={() => onPage(page + 1)}>
          {t("next")}
          <ChevronRight aria-hidden className="size-4" />
        </Button>
      </div>
    </nav>
  );
}

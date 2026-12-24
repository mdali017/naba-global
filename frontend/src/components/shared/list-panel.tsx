"use client";

import type { UseQueryResult } from "@tanstack/react-query";
import clsx from "clsx";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { Page } from "@/lib/api-client";
import { Pagination } from "./pagination";
import { QueryState } from "./query-state";

type ListPanelProps<Row> = {
  label: string;
  query: UseQueryResult<Page<Row>>;
  filters: ReactNode;
  /** Whether a search or filter is active, so an empty list can offer to clear it. */
  filtered: boolean;
  onClear: () => void;
  onPage: (page: number) => void;
  children: (rows: Row[]) => ReactNode;
};

/** The body of every list page: filters, rows, page buttons, and the loading and error states. */
export function ListPanel<Row>(props: ListPanelProps<Row>) {
  const { label, query, filters, filtered, onClear, onPage, children } = props;
  const t = useTranslations("List");
  const tableT = useTranslations("Table");

  return (
    <section
      aria-label={label}
      className="rounded-xl border border-border bg-surface p-4 sm:p-5"
    >
      {filters}
      <QueryState query={query}>
        {(data) => (
          <div
            aria-busy={query.isPlaceholderData}
            className={clsx("transition-opacity", query.isPlaceholderData && "opacity-60")}
          >
            {data.rows.length > 0 ? (
              children(data.rows)
            ) : (
              <div className="flex flex-col items-center gap-4 py-8 text-center text-muted">
                <p>{filtered ? t("noMatches") : tableT("empty")}</p>
                {filtered && (
                  <Button variant="secondary" onClick={onClear}>
                    {t("clearFilters")}
                  </Button>
                )}
              </div>
            )}
            <Pagination data={data} onPage={onPage} />
          </div>
        )}
      </QueryState>
    </section>
  );
}

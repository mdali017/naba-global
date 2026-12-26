"use client";

import clsx from "clsx";
import { SlidersHorizontal } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/text-field";
import { useFormatters } from "@/lib/use-formatters";
import { useListParams } from "@/lib/use-list-params";

type FiltersProps = { search?: ReactNode; children?: ReactNode; className?: string };

const notFilters = ["search", "sort", "order", "page"];

/**
 * Filters above a list, on one line. What does not fit opens with a button, on a phone as well as
 * on a wide screen. The button counts the filters in use, because one of them may be out of sight.
 */
export function Filters({ search, children, className = "mb-5" }: FiltersProps) {
  const t = useTranslations("List");
  const format = useFormatters();
  const [params] = useListParams();
  const [open, setOpen] = useState(false);
  const inUse = [...params.keys()].filter((name) => !notFilters.includes(name)).length;
  const label = t(open ? "hideFilters" : "showFilters");

  return (
    <div className={clsx("@container/filters", className)}>
      <div className="flex items-start gap-3">
        <div data-open={open || undefined} className="filter-fields grid min-w-0 flex-1 gap-3">
          {search}
          {children}
        </div>
        <div className="filter-more shrink-0">
          {/* As high as the label of a field, so the button is level with the boxes. */}
          <span aria-hidden className="mb-1.5 block text-sm">
            &nbsp;
          </span>
          <Button
            variant="secondary"
            aria-expanded={open}
            title={label}
            onClick={() => setOpen(!open)}
            className="px-3 lg:min-h-11"
          >
            <SlidersHorizontal aria-hidden className="size-4 shrink-0" />
            <span className="@max-[40rem]/filters:sr-only">{label}</span>
            {inUse > 0 && (
              <span className="numeric grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1 text-xs text-on-primary">
                <span aria-hidden>{format.number(inUse)}</span>
                <span className="sr-only">{t("filtersInUse", { count: inUse })}</span>
              </span>
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}

type FilterBarProps = {
  search: string;
  searchHint: string;
  onSearch: (text: string) => void;
  children?: ReactNode;
};

/** Search box with filters. Waits for a pause in typing before it searches. */
export function FilterBar({ search, searchHint, onSearch, children }: FilterBarProps) {
  const t = useTranslations("List");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => () => clearTimeout(timer.current), []);

  // Follows a search that changed elsewhere ("Clear filters"), but never while someone types.
  useEffect(() => {
    const input = inputRef.current;
    if (input && input !== document.activeElement) input.value = search;
  }, [search]);

  function searchNow() {
    clearTimeout(timer.current);
    timer.current = undefined;
    onSearch(inputRef.current?.value.trim() ?? "");
  }

  return (
    <form
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        searchNow();
      }}
    >
      <Filters
        search={
          <TextField
            ref={inputRef}
            type="search"
            label={t("search")}
            placeholder={searchHint}
            defaultValue={search}
            maxLength={100}
            // Before a link is followed: a search that comes later would call the new page off.
            onBlur={() => timer.current && searchNow()}
            onChange={() => {
              clearTimeout(timer.current);
              timer.current = setTimeout(searchNow, 300);
            }}
          />
        }
      >
        {children}
      </Filters>
    </form>
  );
}

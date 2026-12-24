"use client";

import clsx from "clsx";
import { SlidersHorizontal } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/text-field";

/** Filters above a list. On phones they stay behind a button, so the list itself is in sight. */
export function Filters({ search, children }: { search?: ReactNode; children?: ReactNode }) {
  const t = useTranslations("List");
  const [open, setOpen] = useState(false);

  return (
    <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {search}
      {children && (
        <>
          <Button
            variant="secondary"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="sm:hidden"
          >
            <SlidersHorizontal aria-hidden className="size-4" />
            {t(open ? "hideFilters" : "showFilters")}
          </Button>
          <div className={clsx(open ? "contents" : "hidden sm:contents")}>{children}</div>
        </>
      )}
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

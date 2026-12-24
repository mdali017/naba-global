"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useRef } from "react";
import { TextField } from "@/components/ui/text-field";

type FilterBarProps = {
  search: string;
  searchHint: string;
  onSearch: (text: string) => void;
  children?: ReactNode;
};

/** Search box and filters above a list. Waits for a pause in typing before it searches. */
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
    onSearch(inputRef.current?.value.trim() ?? "");
  }

  return (
    <form
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        searchNow();
      }}
      className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
    >
      <TextField
        ref={inputRef}
        type="search"
        label={t("search")}
        placeholder={searchHint}
        defaultValue={search}
        maxLength={100}
        onChange={() => {
          clearTimeout(timer.current);
          timer.current = setTimeout(searchNow, 300);
        }}
      />
      {children}
    </form>
  );
}

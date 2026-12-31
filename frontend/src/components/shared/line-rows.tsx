"use client";

import { Plus, X } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { useFormatters } from "@/lib/use-formatters";

/** The key keeps React from mixing up rows when one is removed. */
export type Keyed<Line> = Line & { key: number };

export const withKeys = <Line,>(lines: Line[]): Keyed<Line>[] =>
  lines.map((line, key) => ({ ...line, key }));

type LineRowsProps<Line> = {
  lines: Keyed<Line>[];
  onChange: (lines: Keyed<Line>[]) => void;
  empty: Line;
  addLabel?: string;
  children: (line: Keyed<Line>, update: (changes: Partial<Line>) => void) => ReactNode;
};

/** The items of a document while it is written. The last one cannot be removed. */
export function LineRows<Line>({ lines, onChange, empty, addLabel, children }: LineRowsProps<Line>) {
  const t = useTranslations("Documents");
  const format = useFormatters();

  return (
    <div className="space-y-3">
      {lines.map((line, index) => (
        <div
          key={line.key}
          role="group"
          aria-label={t("line", { number: format.number(index + 1) })}
          className="rounded-lg border border-border p-3"
        >
          {lines.length > 1 && (
            <div className="-mt-2 -mr-2 mb-1 flex items-center justify-between">
              <p className="text-sm text-muted">{t("line", { number: format.number(index + 1) })}</p>
              <button
                type="button"
                aria-label={t("removeLine", { number: format.number(index + 1) })}
                onClick={() => onChange(lines.filter((row) => row.key !== line.key))}
                className="grid size-11 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-hover hover:text-text lg:size-9"
              >
                <X aria-hidden className="size-4" />
              </button>
            </div>
          )}
          {children(line, (changes) =>
            onChange(lines.map((row) => (row.key === line.key ? { ...row, ...changes } : row))),
          )}
        </div>
      ))}
      <Button
        variant="secondary"
        className="w-full sm:w-auto"
        onClick={() =>
          onChange([...lines, { ...empty, key: Math.max(-1, ...lines.map((row) => row.key)) + 1 }])
        }
      >
        <Plus aria-hidden className="size-4" />
        {addLabel ?? t("addLine")}
      </Button>
    </div>
  );
}

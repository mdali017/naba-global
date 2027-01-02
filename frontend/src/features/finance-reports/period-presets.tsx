"use client";

import clsx from "clsx";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { addDays, endOfMonth, today } from "@/lib/dates";

type PresetKey = "today" | "thisMonth" | "lastMonth" | "thisYear";

function rangeFor(key: PresetKey) {
  const now = today();
  const monthStart = `${now.slice(0, 7)}-01`;
  switch (key) {
    case "today":
      return { from: now, to: now };
    case "thisMonth":
      return { from: monthStart, to: now };
    case "lastMonth": {
      const prevEnd = addDays(monthStart, -1);
      return { from: `${prevEnd.slice(0, 7)}-01`, to: endOfMonth(prevEnd) };
    }
    case "thisYear":
      return { from: `${now.slice(0, 4)}-01-01`, to: now };
  }
}

// Check thisMonth before today/thisYear so only one pill highlights on the 1st of a month or year.
const matchOrder: PresetKey[] = ["thisMonth", "lastMonth", "thisYear", "today"];
const presets: PresetKey[] = ["today", "thisMonth", "lastMonth", "thisYear"];

export function PeriodPresets({
  from,
  to,
  onSelect,
}: {
  from: string;
  to: string;
  onSelect: (range: { from: string; to: string }) => void;
}) {
  const t = useTranslations("FinanceReports.periods");
  const [picked, setPicked] = useState<{ key: PresetKey; from: string; to: string }>();

  const matchedKey =
    picked && picked.from === from && picked.to === to
      ? picked.key
      : matchOrder.find((key) => {
          const range = rangeFor(key);
          return range.from === from && range.to === to;
        });

  return (
    <div className="mb-3 flex flex-wrap gap-2" role="group">
      {presets.map((key) => {
        const range = rangeFor(key);
        const active = matchedKey === key;
        return (
          <button
            key={key}
            type="button"
            aria-pressed={active}
            onClick={() => {
              setPicked({ key, ...range });
              onSelect(range);
            }}
            className={clsx(
              "inline-flex min-h-11 items-center rounded-lg border px-3 text-sm font-medium transition-colors lg:min-h-9",
              active
                ? "border-primary bg-primary text-on-primary"
                : "border-border bg-surface text-text hover:bg-surface-hover",
            )}
          >
            {t(key)}
          </button>
        );
      })}
    </div>
  );
}

import { useTranslations } from "next-intl";
import { SelectField } from "@/components/ui/select-field";
import { TextField } from "@/components/ui/text-field";
import { useFormatters } from "@/lib/use-formatters";
import { periods } from "./api";

type PeriodFilterProps = {
  params: URLSearchParams;
  change: (changes: Record<string, string>) => void;
  /** The days on screen, as the API worked them out. */
  days?: { from: string; to: string };
};

/** One row for everything below it: a usual period, or days of one's own. */
export function PeriodFilter({ params, change, days }: PeriodFilterProps) {
  const t = useTranslations("Dashboard");
  const listT = useTranslations("List");
  const format = useFormatters();
  const isOwn = params.has("from") || params.has("to");
  const from = params.get("from") ?? days?.from ?? "";
  const to = params.get("to") ?? days?.to ?? "";

  function choose(value: string) {
    if (value !== "own") change({ period: value === "month" ? "" : value, from: "", to: "" });
    // Starts with the days that are on screen now.
    else if (days) change({ period: "", from: days.from, to: days.to });
  }

  return (
    <div className="mb-4 grid gap-3 sm:flex sm:flex-wrap sm:items-end">
      <SelectField
        label={t("period")}
        className="sm:w-56"
        value={isOwn ? "own" : (params.get("period") ?? "month")}
        onChange={(event) => choose(event.target.value)}
        options={[...periods, "own" as const].map((value) => ({
          value,
          label: t(`periods.${value}`),
        }))}
      />
      {isOwn ? (
        <>
          <TextField
            label={listT("from")}
            type="date"
            className="sm:w-44"
            value={from}
            max={to}
            onChange={(event) => event.target.value && change({ from: event.target.value, to })}
          />
          <TextField
            label={listT("to")}
            type="date"
            className="sm:w-44"
            value={to}
            min={from}
            onChange={(event) => event.target.value && change({ from, to: event.target.value })}
          />
        </>
      ) : (
        days && (
          <p className="text-sm text-muted sm:pb-3">
            {days.from === days.to
              ? format.date(days.to)
              : `${format.date(days.from)} – ${format.date(days.to)}`}
          </p>
        )
      )}
    </div>
  );
}

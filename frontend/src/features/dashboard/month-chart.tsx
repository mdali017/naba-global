"use client";

import { ChevronDown } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  type TooltipContentProps,
  XAxis,
  YAxis,
} from "recharts";
import { DataTable } from "@/components/shared/data-table";
import { useFormatters } from "@/lib/use-formatters";
import type { MonthFigures } from "./api";
import { axisTicks } from "./axis-ticks";

/** What was earned, what came in and what was spent keep their color in every chart. */
const colors = {
  earned: { fill: "var(--chart-1)", swatch: "bg-chart-1" },
  collected: { fill: "var(--chart-2)", swatch: "bg-chart-2" },
  spent: { fill: "var(--chart-3)", swatch: "bg-chart-3" },
};

type Series = { key: Exclude<keyof MonthFigures, "month">; label: string; color: keyof typeof colors };
type Point = { month: string; source: MonthFigures } & Partial<Record<Series["key"], number>>;

const axisTick = { fill: "var(--muted)", fontSize: 12 };

type MonthChartProps = { title: string; months: MonthFigures[]; series: Series[] };

/** Amounts per month next to each other, with the same amounts as a table below. */
export function MonthChart({ title, months, series }: MonthChartProps) {
  const t = useTranslations("Dashboard");
  const format = useFormatters();
  const isBangla = useLocale() === "bn";

  if (months.every((row) => series.every(({ key }) => Number(row[key]) === 0))) {
    return <p className="py-8 text-center text-muted">{t("emptyChart")}</p>;
  }

  // Bars are drawn with plain numbers. Every amount in words comes from the exact text.
  const points = months.map(
    (source): Point => ({
      month: source.month,
      source,
      ...Object.fromEntries(series.map(({ key }) => [key, Number(source[key])])),
    }),
  );
  const ticks = axisTicks(points.flatMap((point) => series.map(({ key }) => point[key]!)));
  const monthOf = (month: string) => format.monthYear(month.slice(0, 7));

  function renderTooltip({ active, payload }: TooltipContentProps) {
    const point = payload?.[0]?.payload as Point | undefined;
    if (!active || !point) return null;

    return (
      <div className="rounded-lg border border-border bg-surface px-3 py-2 text-sm shadow-lg">
        <p className="text-muted">{monthOf(point.month)}</p>
        {series.map(({ key, label, color }) => (
          <p key={key} className="flex items-center gap-2">
            <span aria-hidden className={`h-0.5 w-3 ${colors[color].swatch}`} />
            <span className="font-semibold">{format.money(point.source[key]!)}</span>
            <span className="text-muted">{label}</span>
          </p>
        ))}
      </div>
    );
  }

  return (
    <>
      <ul className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted">
        {series.map(({ key, label, color }) => (
          <li key={key} className="flex items-center gap-2">
            <span aria-hidden className={`size-3 rounded-sm ${colors[color].swatch}`} />
            {label}
          </li>
        ))}
      </ul>

      <div className="h-64 sm:h-72">
        <ResponsiveContainer initialDimension={{ width: 320, height: 256 }}>
          <BarChart
            data={points}
            barGap={2}
            barCategoryGap="28%"
            margin={{ top: 4, right: 0, bottom: 0, left: 0 }}
          >
            <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
            <XAxis
              dataKey="month"
              tickFormatter={format.month}
              tick={axisTick}
              tickLine={false}
              axisLine={false}
              // A year of months has no room for every name on a phone.
              interval={points.length > 6 ? "equidistantPreserveStart" : 0}
            />
            <YAxis
              ticks={ticks}
              domain={[ticks[0]!, ticks.at(-1)!]}
              tickFormatter={format.compact}
              tick={axisTick}
              tickLine={false}
              axisLine={false}
              width={isBangla ? 48 : 40}
            />
            <Tooltip content={renderTooltip} cursor={{ fill: "var(--surface-hover)" }} />
            {/* The bars stand on zero, also when a month went below it. */}
            <ReferenceLine y={0} stroke="var(--chart-grid)" />
            {series.map(({ key, color }) => (
              <Bar
                key={key}
                dataKey={key}
                fill={colors[color].fill}
                maxBarSize={24}
                radius={[4, 4, 0, 0]}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>

      <details className="group mt-3 text-sm">
        <summary className="flex min-h-11 w-fit cursor-pointer items-center gap-1 text-muted hover:text-text lg:min-h-8">
          {t("viewAsTable")}
          <ChevronDown aria-hidden className="size-4 transition-transform group-open:rotate-180" />
        </summary>
        <div className="pt-2">
          <DataTable
            caption={title}
            rows={months}
            rowKey={(row) => row.month}
            columns={[
              { key: "month", header: t("month"), nowrap: true, cell: (row) => monthOf(row.month) },
              ...series.map(({ key, label }) => ({
                key,
                header: label,
                align: "end" as const,
                cell: (row: MonthFigures) => format.money(row[key]!),
              })),
            ]}
          />
        </div>
      </details>
    </>
  );
}

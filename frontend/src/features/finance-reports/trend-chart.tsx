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
import { axisTicks } from "@/features/dashboard/axis-ticks";
import type { AmountText } from "@/lib/formatters";
import { useFormatters } from "@/lib/use-formatters";

const palette = {
  c1: { fill: "var(--chart-1)", swatch: "bg-chart-1" },
  c2: { fill: "var(--chart-2)", swatch: "bg-chart-2" },
  c3: { fill: "var(--chart-3)", swatch: "bg-chart-3" },
};

export type TrendPoint = { month: string } & Record<string, string | number | undefined>;
export type TrendSeries = {
  key: string;
  label: string;
  color: keyof typeof palette;
  kind: "money" | "count" | "quantity";
};

const axisTick = { fill: "var(--muted)", fontSize: 12 };

/** Accessible monthly bar chart using only design tokens, with a table fallback below. */
export function TrendChart({
  title,
  points,
  series,
  truncated,
}: {
  title: string;
  points: TrendPoint[];
  series: TrendSeries[];
  truncated?: boolean;
}) {
  const t = useTranslations("FinanceReports.chart");
  const format = useFormatters();
  const isBangla = useLocale() === "bn";

  const hasData = points.some((point) => series.some(({ key }) => Number(point[key] ?? 0) !== 0));
  if (!hasData) {
    return <p className="py-8 text-center text-muted">{t("empty")}</p>;
  }

  const formatValue = (kind: TrendSeries["kind"], raw: string | number | undefined) => {
    const text = String(raw ?? 0) as AmountText;
    return kind === "money" ? format.money(text) : format.number(text);
  };
  const monthOf = (month: string) => format.monthYear(month.slice(0, 7));

  const chartData = points.map((source) => ({
    month: source.month,
    source,
    ...Object.fromEntries(series.map(({ key }) => [key, Number(source[key] ?? 0)])),
  }));
  const ticks = axisTicks(
    chartData.flatMap((point) =>
      series.map(({ key }) => Number((point as Record<string, unknown>)[key] ?? 0)),
    ),
  );

  function renderTooltip({ active, payload }: TooltipContentProps) {
    const item = payload?.[0]?.payload as { month: string; source: TrendPoint } | undefined;
    if (!active || !item) return null;
    return (
      <div className="rounded-lg border border-border bg-surface px-3 py-2 text-sm shadow-lg">
        <p className="text-muted">{monthOf(item.month)}</p>
        {series.map(({ key, label, color, kind }) => (
          <p key={key} className="flex items-center gap-2">
            <span aria-hidden className={`h-0.5 w-3 ${palette[color].swatch}`} />
            <span className="numeric font-semibold">{formatValue(kind, item.source[key])}</span>
            <span className="text-muted">{label}</span>
          </p>
        ))}
      </div>
    );
  }

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted">
          {series.map(({ key, label, color }) => (
            <li key={key} className="flex items-center gap-2">
              <span aria-hidden className={`size-3 rounded-sm ${palette[color].swatch}`} />
              {label}
            </li>
          ))}
        </ul>
        {truncated && <p className="text-xs text-muted">{t("truncated")}</p>}
      </div>

      <div className="h-64 sm:h-72">
        <ResponsiveContainer initialDimension={{ width: 320, height: 256 }}>
          <BarChart
            data={chartData}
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
              interval={chartData.length > 6 ? "equidistantPreserveStart" : 0}
            />
            <YAxis
              ticks={ticks}
              domain={[ticks[0]!, ticks.at(-1)!]}
              tickFormatter={format.compact}
              tick={axisTick}
              tickLine={false}
              axisLine={false}
              width={isBangla ? 52 : 44}
            />
            <Tooltip content={renderTooltip} cursor={{ fill: "var(--surface-hover)" }} />
            <ReferenceLine y={0} stroke="var(--chart-grid)" />
            {series.map(({ key, color }) => (
              <Bar
                key={key}
                dataKey={key}
                fill={palette[color].fill}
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
            rows={points}
            rowKey={(row) => row.month}
            columns={[
              { key: "month", header: t("month"), nowrap: true, cell: (row) => monthOf(row.month) },
              ...series.map(({ key, label, kind }) => ({
                key,
                header: label,
                align: "end" as const,
                cell: (row: TrendPoint) => formatValue(kind, row[key]),
              })),
            ]}
          />
        </div>
      </details>
    </>
  );
}

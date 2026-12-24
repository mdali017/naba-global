"use client";

import { ChevronDown } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  type TooltipContentProps,
  XAxis,
  YAxis,
} from "recharts";
import { DataTable } from "@/components/shared/data-table";
import { useFormatters } from "@/lib/use-formatters";

type MonthTotal = { month: string; sales: number; collections: number };

const series = [
  { key: "sales", label: "salesSeries", fill: "var(--chart-1)", swatch: "bg-chart-1" },
  { key: "collections", label: "collectionsSeries", fill: "var(--chart-2)", swatch: "bg-chart-2" },
] as const;

const axisTick = { fill: "var(--muted)", fontSize: 12 };

export function SalesChart({ data }: { data: MonthTotal[] }) {
  const t = useTranslations("Dashboard");
  const tableT = useTranslations("Table");
  const format = useFormatters();
  const isBangla = useLocale() === "bn";

  function renderTooltip({ active, payload }: TooltipContentProps) {
    const row = payload?.[0]?.payload as MonthTotal | undefined;
    if (!active || !row) return null;

    return (
      <div className="rounded-lg border border-border bg-surface px-3 py-2 text-sm shadow-lg">
        <p className="text-muted">{format.month(row.month)}</p>
        {series.map((item) => (
          <p key={item.key} className="flex items-center gap-2">
            <span aria-hidden className={`h-0.5 w-3 ${item.swatch}`} />
            <span className="font-semibold">{format.moneyWhole(row[item.key])}</span>
            <span className="text-muted">{t(item.label)}</span>
          </p>
        ))}
      </div>
    );
  }

  return (
    <>
      <ul className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted">
        {series.map((item) => (
          <li key={item.key} className="flex items-center gap-2">
            <span aria-hidden className={`size-3 rounded-sm ${item.swatch}`} />
            {t(item.label)}
          </li>
        ))}
      </ul>

      <div className="h-64 sm:h-72">
        <ResponsiveContainer initialDimension={{ width: 320, height: 256 }}>
          <BarChart data={data} barGap={2} barCategoryGap="28%" margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
            <XAxis
              dataKey="month"
              tickFormatter={format.month}
              tick={axisTick}
              tickLine={false}
              axisLine={{ stroke: "var(--chart-grid)" }}
              interval={0}
            />
            <YAxis
              tickFormatter={format.compact}
              tick={axisTick}
              tickLine={false}
              axisLine={false}
              width={isBangla ? 48 : 40}
            />
            <Tooltip content={renderTooltip} cursor={{ fill: "var(--surface-hover)" }} />
            {series.map((item) => (
              <Bar
                key={item.key}
                dataKey={item.key}
                fill={item.fill}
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
            caption={t("salesVsCollections")}
            rows={data}
            rowKey={(row) => row.month}
            emptyText={tableT("empty")}
            columns={[
              { key: "month", header: t("monthColumn"), cell: (row) => format.month(row.month) },
              ...series.map((item) => ({
                key: item.key,
                header: t(item.label),
                align: "end" as const,
                cell: (row: MonthTotal) => format.moneyWhole(row[item.key]),
              })),
            ]}
          />
        </div>
      </details>
    </>
  );
}

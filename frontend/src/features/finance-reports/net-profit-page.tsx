"use client";

import clsx from "clsx";
import Decimal from "decimal.js";
import { useTranslations } from "next-intl";
import { Filters } from "@/components/shared/filter-bar";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { StatCard } from "@/components/shared/stat-card";
import { TextLink } from "@/components/shared/text-link";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { TextField } from "@/components/ui/text-field";
import { useExpenseLabel } from "@/features/expenses/expenses-page";
import { today } from "@/lib/dates";
import { useFormatters } from "@/lib/use-formatters";
import { useListParams } from "@/lib/use-list-params";
import { type FinanceNetProfitSummary, useFinanceNetProfitSummary } from "./api";
import { PeriodPresets } from "./period-presets";
import { TrendChart, type TrendSeries } from "./trend-chart";

export function NetProfitPage() {
  const t = useTranslations("FinanceReports.netProfit");
  const listT = useTranslations("List");
  const [params, change] = useListParams();

  const to = params.get("to") ?? today();
  const from = params.get("from") ?? `${to.slice(0, 7)}-01`;
  const summaryQuery = new URLSearchParams({ from, to }).toString();
  const summary = useFinanceNetProfitSummary(summaryQuery);

  return (
    <>
      <PageHeader
        title={t("title")}
        meta={
          <span className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            <TextLink href={`/finance/sales-report?from=${from}&to=${to}`}>
              {t("openSalesProfit")}
            </TextLink>
            <TextLink href={`/finance/expenses?from=${from}&to=${to}`}>
              {t("openExpenses")}
            </TextLink>
            <TextLink href={`/salary-payments?from=${from}&to=${to}`}>
              {t("openSalaries")}
            </TextLink>
          </span>
        }
      />

      <p className="-mt-3 mb-4 max-w-3xl text-sm text-muted">{t("note")}</p>

      <PeriodPresets
        from={from}
        to={to}
        onSelect={({ from: nextFrom, to: nextTo }) =>
          change({ from: nextFrom, to: nextTo })
        }
      />

      <div className="mb-4">
        <Filters>
          <TextField
            label={listT("from")}
            type="date"
            value={from}
            max={to}
            onChange={(event) => event.target.value && change({ from: event.target.value, to })}
          />
          <TextField
            label={listT("to")}
            type="date"
            value={to}
            min={from}
            onChange={(event) => event.target.value && change({ from, to: event.target.value })}
          />
        </Filters>
      </div>

      <QueryState query={summary}>
        {(data) => (
          <div
            aria-busy={summary.isPlaceholderData}
            className={clsx("space-y-4 transition-opacity", summary.isPlaceholderData && "opacity-60")}
          >
            <NetProfitBody data={data} from={from} to={to} />
          </div>
        )}
      </QueryState>
    </>
  );
}

function NetProfitBody({
  data,
  from,
  to,
}: {
  data: FinanceNetProfitSummary;
  from: string;
  to: string;
}) {
  const t = useTranslations("FinanceReports.netProfit");
  const format = useFormatters();
  const expenseLabel = useExpenseLabel();
  const isLoss = new Decimal(data.netProfit).isNegative();

  const cards = [
    {
      label: t("salesProfit"),
      value: format.money(data.salesProfit),
      note: t("salesProfitNote", {
        revenue: format.money(data.salesRevenue),
        cost: format.money(data.productionCost),
      }),
    },
    {
      label: t("otherIncome"),
      value: format.money(data.otherIncome),
      note: t("otherIncomeHint"),
    },
    {
      label: t("totalExpenses"),
      value: format.money(data.totalExpenses),
      note: t("expensesSplit", {
        office: format.money(data.officeExpensesTotal),
        salary: format.money(data.salariesTotal),
      }),
    },
    {
      label: isLoss ? t("netLoss") : t("netProfit"),
      value: format.money(data.netProfit),
      note:
        data.netMarginPercent != null
          ? t("netMargin", { percent: format.number(data.netMarginPercent) })
          : t("noSales"),
    },
  ];
  const longest = Math.max(...cards.map((card) => card.value.length));

  const series: TrendSeries[] = [
    { key: "salesProfit", label: t("salesProfit"), color: "c1", kind: "money" },
    { key: "expenses", label: t("totalExpenses"), color: "c2", kind: "money" },
    { key: "netProfit", label: t("netProfit"), color: "c3", kind: "money" },
  ];

  const kindLabel: Record<FinanceNetProfitSummary["expenseRows"][number]["kind"], string> = {
    SALARY: t("kindSalary"),
    OPERATING: t("kindOperating"),
    COMMISSION: t("kindCommission"),
    ADJUSTMENT: t("kindAdjustment"),
  };

  return (
    <>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {cards.map((card) => (
          <StatCard key={card.label} {...card} oneLineFor={longest} />
        ))}
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card
          title={t("calculationTitle")}
          action={
            <Badge tone={isLoss ? "danger" : "success"}>
              {isLoss ? t("lossBadge") : t("profitBadge")}
            </Badge>
          }
        >
          <dl className="divide-y divide-border text-sm">
            <Row
              label={t("salesRevenue")}
              note={t("qtyNote", { qty: format.number(data.orderedQty) })}
              value={format.money(data.salesRevenue)}
            />
            <Row label={t("lessProductionCost")} value={format.money(data.productionCost)} />
            <Row
              label={t("salesProfit")}
              note={
                data.salesMarginPercent != null
                  ? t("margin", { percent: format.number(data.salesMarginPercent) })
                  : undefined
              }
              value={format.money(data.salesProfit)}
              strong
            />
            <Row label={t("addOtherIncome")} value={format.money(data.otherIncome)} />
            <Row label={t("lessSalaries")} value={format.money(data.salariesTotal)} />
            <Row label={t("lessOfficeExpenses")} value={format.money(data.officeExpensesTotal)} />
            {new Decimal(data.commissionsTotal).gt(0) && (
              <Row label={t("lessCommissions")} value={format.money(data.commissionsTotal)} />
            )}
            {!new Decimal(data.adjustmentsTotal).isZero() && (
              <Row label={t("lessAdjustments")} value={format.money(data.adjustmentsTotal)} />
            )}
            <Row label={t("totalExpenses")} value={format.money(data.totalExpenses)} strong />
            <Row
              label={isLoss ? t("netLoss") : t("netProfit")}
              value={format.money(data.netProfit)}
              tone={isLoss ? "danger" : "success"}
              strong
            />
          </dl>

          {new Decimal(data.productionOverhead).gt(0) && (
            <p className="mt-3 rounded-lg bg-info-soft px-3 py-2 text-xs text-info sm:text-sm">
              {t("overheadNote", { amount: format.money(data.productionOverhead) })}
            </p>
          )}
          {data.books && (
            <p className="mt-3 rounded-lg bg-surface-hover/50 px-3 py-2 text-xs text-muted sm:text-sm">
              {t("booksNote", {
                netSales: format.money(data.books.netSales),
                cogs: format.money(data.books.costOfSales),
                netProfit: format.money(data.books.netProfit),
              })}
            </p>
          )}
        </Card>

        <Card title={t("expenseBreakdownTitle")}>
          {data.expenseRows.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted">{t("noExpenses")}</p>
          ) : (
            <ul className="divide-y divide-border">
              {data.expenseRows.map((row) => {
                const share = row.sharePercent ? Number(row.sharePercent) : 0;
                const width = Math.min(Math.max(share, 0), 100);
                return (
                  <li key={row.accountId} className="space-y-1.5 py-3 first:pt-0 last:pb-0">
                    <div className="flex items-baseline justify-between gap-3 text-sm">
                      <div className="min-w-0">
                        <TextLink
                          href={`/accounts/book?accountId=${row.accountId}&from=${from}&to=${to}`}
                        >
                          {expenseLabel(row)}
                        </TextLink>
                        <span className="ml-2 text-xs text-muted">{kindLabel[row.kind]}</span>
                      </div>
                      <div className="numeric shrink-0 text-right">
                        <span className="font-medium">{format.money(row.amount)}</span>
                        {row.sharePercent != null && (
                          <span className="ml-2 text-xs text-muted">
                            {format.number(row.sharePercent)}%
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-hover">
                      <div
                        className={clsx(
                          "h-full rounded-full",
                          row.kind === "SALARY" ? "bg-chart-2" : "bg-chart-1",
                        )}
                        style={{ width: `${width}%` }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>

      <Card title={t("trendTitle")}>
        <TrendChart
          title={t("trendTitle")}
          points={data.monthly}
          series={series}
          truncated={data.chartPeriod.truncated}
        />
      </Card>
    </>
  );
}

function Row({
  label,
  value,
  note,
  strong = false,
  tone,
}: {
  label: string;
  value: string;
  note?: string;
  strong?: boolean;
  tone?: "success" | "danger";
}) {
  return (
    <div className={clsx("flex items-baseline justify-between gap-4 py-2", strong && "font-semibold")}>
      <dt className={strong ? "text-text" : "text-muted"}>
        {label}
        {note && <span className="ml-2 text-xs font-normal text-muted">({note})</span>}
      </dt>
      <dd
        className={clsx(
          "numeric shrink-0 whitespace-nowrap",
          tone === "success" && "text-success",
          tone === "danger" && "text-danger",
        )}
      >
        {value}
      </dd>
    </div>
  );
}

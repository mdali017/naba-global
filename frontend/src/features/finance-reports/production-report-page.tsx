"use client";

import clsx from "clsx";
import { useLocale, useTranslations } from "next-intl";
import { DataTable } from "@/components/shared/data-table";
import { ActionBar } from "@/components/shared/document-actions";
import { ExportButton } from "@/components/shared/export-button";
import { Filters } from "@/components/shared/filter-bar";
import { PageHeader } from "@/components/shared/page-header";
import { PrintButton } from "@/components/shared/print-button";
import { QueryState } from "@/components/shared/query-state";
import { StatCard } from "@/components/shared/stat-card";
import { TextLink } from "@/components/shared/text-link";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { SelectField } from "@/components/ui/select-field";
import { TextField } from "@/components/ui/text-field";
import { useReportSetup } from "@/features/reports/api";
import { today } from "@/lib/dates";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import { pickParams, useListParams } from "@/lib/use-list-params";
import { type FinanceProductionSummary, useFinanceProductionSummary } from "./api";
import { PeriodPresets } from "./period-presets";
import { TrendChart, type TrendSeries } from "./trend-chart";

export function ProductionReportPage() {
  const t = useTranslations("FinanceReports");
  const prodT = useTranslations("FinanceReports.production");
  const listT = useTranslations("List");
  const locale = useLocale();
  const { permissions } = useSession();
  const [params, change] = useListParams();
  const setup = useReportSetup("ready-products-cost");

  const to = params.get("to") ?? today();
  const from = params.get("from") ?? `${to.slice(0, 7)}-01`;
  const filterParams = new URLSearchParams(pickParams(params, ["itemId"]));
  filterParams.set("from", from);
  filterParams.set("to", to);
  const filterQuery = filterParams.toString();

  const summary = useFinanceProductionSummary(filterQuery);
  const mayExport = permissions.includes("reports.export");

  return (
    <>
      <PageHeader
        title={prodT("title")}
        meta={
          <span className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            <TextLink href="/reports">{t("allReports")}</TextLink>
            {permissions.includes("inventory.view") && (
              <TextLink href="/inventory">{prodT("openInventory")}</TextLink>
            )}
            {permissions.includes("orders.view") && (
              <TextLink href={`/finance/sales-report?from=${from}&to=${to}`}>
                {prodT("openSalesReport")}
              </TextLink>
            )}
          </span>
        }
        actions={
          mayExport && (
            <ActionBar>
              <ExportButton
                path={`/reports/ready-products-cost/export?${filterQuery}&language=${locale}`}
                name="production-report"
              />
              <PrintButton
                prints={[
                  {
                    label: prodT("readyProductsTitle"),
                    path: `/reports/ready-products-cost/pdf?${filterQuery}`,
                    name: "production-report",
                  },
                ]}
              />
            </ActionBar>
          )
        }
      />

      <p className="-mt-3 mb-4 max-w-3xl text-sm text-muted">{prodT("noteReadyOnly")}</p>

      <PeriodPresets
        from={from}
        to={to}
        onSelect={({ from: nextFrom, to: nextTo }) => change({ from: nextFrom, to: nextTo, page: "1" })}
      />

      <div className="mb-4">
        <Filters>
          <TextField
            label={listT("from")}
            type="date"
            value={from}
            max={to}
            onChange={(event) => event.target.value && change({ from: event.target.value, to, page: "1" })}
          />
          <TextField
            label={listT("to")}
            type="date"
            value={to}
            min={from}
            onChange={(event) => event.target.value && change({ from, to: event.target.value, page: "1" })}
          />
          {(setup.data?.filters ?? []).map(({ name, label, options }) => (
            <SelectField
              key={name}
              label={label}
              value={params.get(name) ?? ""}
              onChange={(event) => change({ [name]: event.target.value, page: "1" })}
              options={[{ value: "", label: listT("all") }, ...options]}
            />
          ))}
        </Filters>
      </div>

      <QueryState query={summary}>
        {(data) => (
          <div
            aria-busy={summary.isPlaceholderData}
            className={clsx("space-y-4 transition-opacity", summary.isPlaceholderData && "opacity-60")}
          >
            <ProductionSummaryBody data={data} filterQuery={filterQuery} />
          </div>
        )}
      </QueryState>
    </>
  );
}

function ProductionSummaryBody({
  data,
  filterQuery,
}: {
  data: FinanceProductionSummary;
  filterQuery: string;
}) {
  const prodT = useTranslations("FinanceReports.production");
  const format = useFormatters();
  const { permissions } = useSession();
  const { readyProducts, monthly, chartPeriod } = data;

  const hasCost = readyProducts.totalMfgCost !== undefined;
  const hasProfit = readyProducts.profitLoss !== undefined;
  const hasSales = readyProducts.salesRevenue !== undefined;

  const profitVal = Number(readyProducts.profitLoss ?? 0);
  const profitLabel =
    profitVal > 0 ? prodT("profitLabel") : profitVal < 0 ? prodT("lossLabel") : prodT("breakEven");

  const cards = [
    {
      label: prodT("readyProductsCount"),
      value: format.number(readyProducts.totalCount),
      note: prodT("readyProductsStockHint", {
        stock: format.number(readyProducts.withStockCount),
        stockedIn: format.number(readyProducts.stockedInPeriodCount),
      }),
    },
    ...(hasCost
      ? [
          {
            label: prodT("totalMfgCost"),
            value: format.money(readyProducts.totalMfgCost!),
            note: prodT("stockInCostHint", {
              amount: format.money(readyProducts.stockInCost ?? "0.00"),
            }),
          },
        ]
      : []),
    ...(hasSales
      ? [
          {
            label: prodT("soldRevenue"),
            value: format.money(readyProducts.salesRevenue!),
            note:
              readyProducts.soldMfgCost !== undefined
                ? prodT("soldCostHint", { amount: format.money(readyProducts.soldMfgCost) })
                : prodT("activeOrdersBasis"),
          },
        ]
      : []),
    ...(hasProfit
      ? [
          {
            label: prodT("profitLossPeriod"),
            value: format.money(readyProducts.profitLoss!),
            note:
              readyProducts.profitMarginPercent != null
                ? `${profitLabel} · ${prodT("marginShort", {
                    percent: format.number(readyProducts.profitMarginPercent),
                  })}`
                : readyProducts.expectedStockProfit !== undefined
                  ? prodT("expectedStockProfitHint", {
                      amount: format.money(readyProducts.expectedStockProfit),
                    })
                  : profitLabel,
          },
        ]
      : []),
  ];
  const longest = Math.max(...cards.map((card) => card.value.length));

  const series: TrendSeries[] = [
    ...(hasSales
      ? [{ key: "salesRevenue", label: prodT("soldRevenue"), color: "c1" as const, kind: "money" as const }]
      : []),
    ...(hasCost && hasSales
      ? [{ key: "soldMfgCost", label: prodT("soldMfgCost"), color: "c3" as const, kind: "money" as const }]
      : []),
    ...(hasProfit
      ? [{ key: "profitLoss", label: prodT("profitLossPeriod"), color: "c2" as const, kind: "money" as const }]
      : []),
  ];

  const profitTone = profitVal > 0 ? "success" : profitVal < 0 ? "danger" : "neutral";
  const expectedProfitVal = Number(readyProducts.expectedStockProfit ?? 0);
  const expectedTone =
    expectedProfitVal > 0 ? "success" : expectedProfitVal < 0 ? "danger" : "neutral";

  return (
    <>
      <div
        className={clsx(
          "grid grid-cols-2 gap-4",
          cards.length >= 4 ? "lg:grid-cols-4" : cards.length === 3 ? "lg:grid-cols-3" : "lg:grid-cols-2",
        )}
      >
        {cards.map((card) => (
          <StatCard key={card.label} {...card} oneLineFor={longest} />
        ))}
      </div>

      {hasCost && readyProducts.ledgerDiffers && (
        <p className="rounded-lg bg-info-soft px-3 py-2.5 text-sm text-info">
          {prodT("ledgerDiffersNote", {
            ledger: format.money(readyProducts.ledgerStockValue ?? "0.00"),
            mfg: format.money(readyProducts.totalMfgCost!),
          })}
        </p>
      )}

      {(hasProfit || hasCost) && (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          {hasSales && hasCost && hasProfit && (
            <Card
              title={prodT("periodProfitTitle")}
              action={<Badge tone={profitTone}>{profitLabel}</Badge>}
            >
              <dl className="divide-y divide-border text-sm">
                <CalcRow label={prodT("soldRevenue")} value={format.money(readyProducts.salesRevenue!)} />
                <CalcRow label={prodT("lessSoldCost")} value={format.money(readyProducts.soldMfgCost!)} />
                <CalcRow
                  label={prodT("profitLossPeriod")}
                  value={format.money(readyProducts.profitLoss!)}
                  strong
                  tone={profitVal > 0 ? "success" : profitVal < 0 ? "danger" : undefined}
                />
              </dl>
            </Card>
          )}

          {hasCost && (
            <Card
              title={prodT("stockPotentialTitle")}
              action={
                hasProfit && (
                  <Badge tone={expectedTone}>
                    {expectedProfitVal > 0
                      ? prodT("profitLabel")
                      : expectedProfitVal < 0
                        ? prodT("lossLabel")
                        : prodT("breakEven")}
                  </Badge>
                )
              }
            >
              <dl className="divide-y divide-border text-sm">
                <CalcRow
                  label={prodT("stockAtDealerPrice")}
                  value={format.money(readyProducts.stockAtDealerPrice ?? "0.00")}
                />
                <CalcRow
                  label={prodT("lessTotalMfgCost")}
                  value={format.money(readyProducts.totalMfgCost!)}
                />
                {hasProfit && (
                  <CalcRow
                    label={prodT("expectedStockProfit")}
                    value={format.money(readyProducts.expectedStockProfit!)}
                    strong
                    tone={
                      expectedProfitVal > 0
                        ? "success"
                        : expectedProfitVal < 0
                          ? "danger"
                          : undefined
                    }
                  />
                )}
              </dl>
            </Card>
          )}
        </div>
      )}

      <ReadyProductsCostCard
        readyProducts={readyProducts}
        hasCost={hasCost}
        hasProfit={hasProfit}
        hasSales={hasSales}
        filterQuery={filterQuery}
        mayExport={permissions.includes("reports.export")}
      />

      {series.length > 0 && (
        <Card title={prodT("profitTrendTitle")}>
          <TrendChart
            title={prodT("profitTrendTitle")}
            points={monthly}
            series={series}
            truncated={chartPeriod.truncated}
          />
        </Card>
      )}
    </>
  );
}

function ReadyProductsCostCard({
  readyProducts,
  hasCost,
  hasProfit,
  hasSales,
  filterQuery,
  mayExport,
}: {
  readyProducts: FinanceProductionSummary["readyProducts"];
  hasCost: boolean;
  hasProfit: boolean;
  hasSales: boolean;
  filterQuery: string;
  mayExport: boolean;
}) {
  const prodT = useTranslations("FinanceReports.production");
  const format = useFormatters();
  const locale = useLocale();
  const { permissions } = useSession();

  const totals: Record<string, string> = {};
  if (readyProducts.rows.length > 0) {
    if (hasCost && readyProducts.stockInCost !== undefined) {
      totals.stockInCost = format.money(readyProducts.stockInCost);
    }
    if (hasCost && readyProducts.totalMfgCost !== undefined) {
      totals.totalMfgCost = format.money(readyProducts.totalMfgCost);
    }
    if (hasSales && readyProducts.salesRevenue !== undefined) {
      totals.salesRevenue = format.money(readyProducts.salesRevenue);
    }
    if (hasCost && hasSales && readyProducts.soldMfgCost !== undefined) {
      totals.soldMfgCost = format.money(readyProducts.soldMfgCost);
    }
    if (hasProfit && readyProducts.profitLoss !== undefined) {
      const totalPl = Number(readyProducts.profitLoss);
      totals.profitLoss = format.money(readyProducts.profitLoss);
      if (totalPl !== 0) {
        totals.profitLoss = `${format.money(readyProducts.profitLoss)} (${prodT(
          totalPl > 0 ? "profitLabel" : "lossLabel",
        )})`;
      }
    }
  }

  return (
    <Card
      title={prodT("readyProductsTitle")}
      action={
        mayExport && (
          <TextLink href={`/reports/ready-products-cost?${filterQuery}&language=${locale}`}>
            {prodT("openFullList")}
          </TextLink>
        )
      }
    >
      <p className="mb-3 text-sm text-muted">{prodT("readyProductsMfgNote")}</p>
      <DataTable
        caption={prodT("readyProductsTitle")}
        emptyText={prodT("noReadyProducts")}
        rows={readyProducts.rows}
        rowKey={(row) => row.id}
        totals={totals}
        columns={[
          {
            key: "sku",
            header: prodT("sku"),
            nowrap: true,
            cell: (row) =>
              permissions.includes("inventory.view") ? (
                <TextLink href={`/inventory/${row.id}`}>{row.sku}</TextLink>
              ) : (
                row.sku
              ),
          },
          { key: "item", header: prodT("readyProduct"), cell: (row) => row.item },
          { key: "unit", header: prodT("unit"), cell: (row) => row.unit },
          {
            key: "stockInQty",
            header: prodT("stockInQty"),
            align: "end",
            cell: (row) => format.number(row.stockInQty),
          },
          {
            key: "stockQty",
            header: prodT("currentStock"),
            align: "end",
            cell: (row) => format.number(row.stockQty),
          },
          ...(hasCost
            ? [
                {
                  key: "mfgUnitCost",
                  header: prodT("mfgUnitCost"),
                  align: "end" as const,
                  cell: (row: FinanceProductionSummary["readyProducts"]["rows"][number]) =>
                    row.mfgUnitCost && Number(row.mfgUnitCost) > 0 ? (
                      <span className="flex flex-col items-end">
                        <span>{format.money(row.mfgUnitCost)}</span>
                        {row.costBasis === "AVERAGE" &&
                          row.latestMfgCost &&
                          Number(row.latestMfgCost) > 0 &&
                          Number(row.latestMfgCost) !== Number(row.mfgUnitCost) && (
                            <span className="font-sans text-xs text-muted">
                              {prodT("latestSubLabel", { amount: format.money(row.latestMfgCost) })}
                            </span>
                          )}
                      </span>
                    ) : (
                      "–"
                    ),
                },
                {
                  key: "stockInCost",
                  header: prodT("stockInCost"),
                  align: "end" as const,
                  cell: (row: FinanceProductionSummary["readyProducts"]["rows"][number]) =>
                    row.stockInCost !== undefined ? format.money(row.stockInCost) : "–",
                },
                {
                  key: "totalMfgCost",
                  header: prodT("totalMfgCostShort"),
                  align: "end" as const,
                  cell: (row: FinanceProductionSummary["readyProducts"]["rows"][number]) =>
                    row.totalMfgCost !== undefined ? format.money(row.totalMfgCost) : "–",
                },
              ]
            : []),
          {
            key: "dealerPrice",
            header: prodT("dealerPrice"),
            align: "end",
            cell: (row) => format.money(row.dealerPrice),
          },
          ...(hasSales
            ? [
                {
                  key: "soldQty",
                  header: prodT("soldQty"),
                  align: "end" as const,
                  cell: (row: FinanceProductionSummary["readyProducts"]["rows"][number]) =>
                    format.number(row.soldQty ?? "0"),
                },
                {
                  key: "salesRevenue",
                  header: prodT("salesRevenue"),
                  align: "end" as const,
                  cell: (row: FinanceProductionSummary["readyProducts"]["rows"][number]) =>
                    format.money(row.salesRevenue ?? "0.00"),
                },
              ]
            : []),
          ...(hasCost && hasSales
            ? [
                {
                  key: "soldMfgCost",
                  header: prodT("soldMfgCost"),
                  align: "end" as const,
                  cell: (row: FinanceProductionSummary["readyProducts"]["rows"][number]) =>
                    format.money(row.soldMfgCost ?? "0.00"),
                },
              ]
            : []),
          ...(hasProfit && hasSales
            ? [
                {
                  key: "profitLoss",
                  header: prodT("profitLossShort"),
                  align: "end" as const,
                  cell: (row: FinanceProductionSummary["readyProducts"]["rows"][number]) => {
                    const value = Number(row.profitLoss ?? 0);
                    if (value === 0) return format.money("0.00");
                    return (
                      <span className={value > 0 ? "text-success" : "text-danger"}>
                        {format.money(row.profitLoss!)} (
                        {prodT(value > 0 ? "profitLabel" : "lossLabel")})
                      </span>
                    );
                  },
                },
              ]
            : []),
          ...(hasProfit
            ? [
                {
                  key: "unitMargin",
                  header: prodT("unitMargin"),
                  align: "end" as const,
                  cell: (row: FinanceProductionSummary["readyProducts"]["rows"][number]) =>
                    row.unitMargin != null ? format.money(row.unitMargin) : "–",
                },
              ]
            : []),
        ]}
      />
    </Card>
  );
}

function CalcRow({
  label,
  value,
  strong = false,
  tone,
}: {
  label: string;
  value: string;
  strong?: boolean;
  tone?: "success" | "danger";
}) {
  return (
    <div className={clsx("flex items-baseline justify-between gap-4 py-2", strong && "font-semibold")}>
      <dt className={strong ? "text-text" : "text-muted"}>{label}</dt>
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

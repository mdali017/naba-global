"use client";

import clsx from "clsx";
import { useLocale, useTranslations } from "next-intl";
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
import { type FinanceSalesSummary, useFinanceSalesSummary } from "./api";
import { PeriodPresets } from "./period-presets";
import { LedgerCheckCard, ReportBreakdown } from "./report-breakdown";
import { TrendChart, type TrendSeries } from "./trend-chart";

const filterKeys = ["dealerId", "salesExecutiveId", "territoryId", "itemId", "orderStatus"];
const summaryFilterKeys = ["dealerId", "salesExecutiveId", "territoryId", "itemId"];

export function SalesReportPage() {
  const t = useTranslations("FinanceReports");
  const salesT = useTranslations("FinanceReports.sales");
  const listT = useTranslations("List");
  const locale = useLocale();
  const { permissions } = useSession();
  const [params, change] = useListParams();
  const seesOrders = permissions.includes("orders.view");
  const seesInvoices = permissions.includes("invoices.view");
  const primaryReportKey = seesOrders ? "order-sales" : "sales";
  const setup = useReportSetup(primaryReportKey);

  const to = params.get("to") ?? today();
  const from = params.get("from") ?? `${to.slice(0, 7)}-01`;
  const summaryParams = new URLSearchParams(pickParams(params, summaryFilterKeys));
  summaryParams.set("from", from);
  summaryParams.set("to", to);
  const summaryQuery = summaryParams.toString();

  const tableFilterParams = new URLSearchParams(pickParams(params, filterKeys));
  tableFilterParams.set("from", from);
  tableFilterParams.set("to", to);
  const tableFilterQuery = tableFilterParams.toString();

  const activeBy = params.get("by") ?? setup.data?.by[0]?.value ?? (seesOrders ? "order" : "day");
  const exportParams = new URLSearchParams(tableFilterParams);
  exportParams.set("by", activeBy);
  for (const key of ["search", "sort", "order"]) {
    const value = params.get(key);
    if (value) exportParams.set(key, value);
  }

  const summary = useFinanceSalesSummary(summaryQuery);
  const mayExport = permissions.includes("reports.export");

  return (
    <>
      <PageHeader
        title={salesT("title")}
        meta={
          <span className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            <TextLink href="/reports">{t("allReports")}</TextLink>
            {seesOrders && (
              <TextLink href={`/orders?from=${from}&to=${to}`}>{salesT("openOrders")}</TextLink>
            )}
            {seesInvoices && (
              <TextLink href={`/reports/invoices?from=${from}&to=${to}`}>
                {salesT("viewInvoices")}
              </TextLink>
            )}
            {permissions.includes("returns.view") && (
              <TextLink href={`/reports/sales-returns?from=${from}&to=${to}`}>
                {salesT("viewReturns")}
              </TextLink>
            )}
          </span>
        }
        actions={
          mayExport && (
            <ActionBar>
              <ExportButton
                path={`/reports/${primaryReportKey}/export?${exportParams}&language=${locale}`}
                name={primaryReportKey}
              />
              <PrintButton
                prints={[
                  ...(seesOrders
                    ? [
                        {
                          label: salesT("orderSalesPrint"),
                          path: `/reports/order-sales/pdf?${exportParams}`,
                          name: "order-sales-report",
                        },
                      ]
                    : []),
                  ...(seesInvoices
                    ? [
                        {
                          label: salesT("invoicedPrint"),
                          path: `/reports/sales/pdf?${summaryQuery}`,
                          name: "invoiced-sales-report",
                        },
                      ]
                    : []),
                ]}
              />
            </ActionBar>
          )
        }
      />

      <p className="-mt-3 mb-4 max-w-3xl text-sm text-muted">{salesT("note")}</p>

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
              options={[
                {
                  value: "",
                  label: name === "orderStatus" ? salesT("activeStatusesOption") : listT("all"),
                },
                ...options,
              ]}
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
            <SalesSummaryBody data={data} />
            <ReportBreakdown
              title={seesOrders ? salesT("orderBreakdownTitle") : salesT("breakdownTitle")}
              reportKey={primaryReportKey}
              byOptions={setup.data?.by ?? []}
              activeBy={activeBy}
              search={params.get("search") ?? ""}
              sortParam={params.get("sort")}
              orderParam={params.get("order")}
              page={params.get("page")}
              filterQuery={tableFilterQuery}
              onChange={change}
              onClearSearch={() => change({ search: "", page: "1" })}
            />
          </div>
        )}
      </QueryState>
    </>
  );
}

function SalesSummaryBody({ data }: { data: FinanceSalesSummary }) {
  const salesT = useTranslations("FinanceReports.sales");
  const ledgerT = useTranslations("FinanceReports.ledger");
  const format = useFormatters();
  const { orders, invoiced, reconciliation, monthly, chartPeriod, filteredByItem } = data;

  const cards = orders
    ? [
        {
          label: salesT("activeOrderSales"),
          value: format.money(orders.active.total),
          note: salesT("activeOrderSplit", {
            total: format.number(orders.active.count),
            processing: format.number(orders.processing.count),
            complete: format.number(orders.complete.count),
          }),
        },
        {
          label: salesT("collected"),
          value: format.money(orders.active.paid),
          note:
            orders.collectedPercent != null
              ? salesT("collectedPct", { percent: format.number(orders.collectedPercent) })
              : salesT("notProfit"),
        },
        {
          label: salesT("dueRemaining"),
          value: format.money(orders.active.due),
          note: salesT("processingCount", { count: format.number(orders.processing.count) }),
        },
        ...(orders.profit !== undefined
          ? [
              {
                label: salesT("salesProfit"),
                value: format.money(orders.profit),
                note:
                  orders.cost !== undefined
                    ? salesT("profitNote", {
                        qty: format.number(orders.totalQty),
                        cost: format.money(orders.cost),
                      })
                    : orders.marginPercent != null
                      ? salesT("profitMarginNote", {
                          percent: format.number(orders.marginPercent),
                          qty: format.number(orders.totalQty),
                        })
                      : salesT("noMargin"),
              },
            ]
          : []),
        {
          label: salesT("ordersCancelled"),
          value: format.money(orders.cancelled.total),
          note:
            orders.cancelled.count > 0
              ? salesT("cancelledExcluded", { count: format.number(orders.cancelled.count) })
              : salesT("noCancelled"),
        },
      ]
    : invoiced
      ? [
          {
            label: salesT("netSales"),
            value: format.money(invoiced.netSales),
            note: salesT("invoicesCount", { count: format.number(invoiced.invoices) }),
          },
          {
            label: salesT("totalBilled"),
            value: format.money(invoiced.totalBilled),
            note: salesT("billedHint"),
          },
        ]
      : [];
  const longest = cards.length > 0 ? Math.max(...cards.map((card) => card.value.length)) : undefined;

  const series: TrendSeries[] = [
    ...(orders ? [{ key: "orderTotal", label: salesT("activeOrderSales"), color: "c1" as const, kind: "money" as const }] : []),
    ...(orders ? [{ key: "paid", label: salesT("collected"), color: "c2" as const, kind: "money" as const }] : []),
    ...(orders && orders.profit !== undefined
      ? [{ key: "profit", label: salesT("salesProfit"), color: "c3" as const, kind: "money" as const }]
      : invoiced
        ? [{ key: "invoicedNet", label: salesT("invoicedNet"), color: "c3" as const, kind: "money" as const }]
        : []),
  ];

  const ledgerLabels: Record<string, string> = {
    netSales: salesT("netSales"),
    tax: salesT("tax"),
    transport: salesT("transport"),
    costOfSales: salesT("costOfSales"),
  };

  return (
    <>
      {filteredByItem && orders && (
        <p className="rounded-lg bg-info-soft px-3 py-2.5 text-sm text-info">
          {salesT("ordersFilteredItem")}
        </p>
      )}

      <div
        className={clsx(
          "grid grid-cols-2 gap-4",
          cards.length >= 5
            ? "md:grid-cols-3 lg:grid-cols-5"
            : cards.length === 4
              ? "lg:grid-cols-4"
              : "lg:grid-cols-2",
        )}
      >
        {cards.map((card) => (
          <StatCard key={card.label} {...card} oneLineFor={longest} />
        ))}
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        {orders && (
          <Card title={salesT("orderSummaryTitle")}>
            <dl className="divide-y divide-border text-sm">
              <CalcRow
                label={salesT("ordersProcessing")}
                note={salesT("orderCount", { count: format.number(orders.processing.count) })}
                value={format.money(orders.processing.total)}
              />
              <CalcRow
                label={salesT("ordersComplete")}
                note={salesT("orderCount", { count: format.number(orders.complete.count) })}
                value={format.money(orders.complete.total)}
              />
              <CalcRow
                label={salesT("activeOrderSales")}
                value={format.money(orders.active.total)}
                strong
              />
              <CalcRow label={salesT("grossItems")} value={format.money(orders.active.gross)} />
              <CalcRow label={salesT("lessDiscount")} value={format.money(orders.active.discount)} />
              <CalcRow label={salesT("netExVat")} value={format.money(orders.active.net)} />
              <CalcRow label={salesT("orderedQty")} value={format.number(orders.totalQty)} />
              {orders.cost !== undefined && (
                <CalcRow label={salesT("lessProductionCost")} value={format.money(orders.cost)} />
              )}
              {orders.profit !== undefined && (
                <CalcRow
                  label={salesT("salesProfit")}
                  note={
                    orders.marginPercent != null
                      ? salesT("margin", { percent: format.number(orders.marginPercent) })
                      : salesT("noMargin")
                  }
                  value={format.money(orders.profit)}
                  strong
                />
              )}
              <CalcRow label={salesT("addVat")} value={format.money(orders.active.tax)} />
              <CalcRow label={salesT("addTransport")} value={format.money(orders.active.transport)} />
              <CalcRow label={salesT("collected")} value={format.money(orders.active.paid)} strong />
              <CalcRow label={salesT("dueRemaining")} value={format.money(orders.active.due)} strong />
            </dl>
          </Card>
        )}

        {invoiced && (
          <Card
            title={salesT("accountingStatusTitle")}
            action={
              reconciliation && (
                <Badge tone={reconciliation.agrees ? "success" : "danger"}>
                  {ledgerT(reconciliation.agrees ? "agrees" : "differs")}
                </Badge>
              )
            }
          >
            <p className="mb-3 text-xs text-muted sm:text-sm">{salesT("accountingStatusNote")}</p>
            <dl className="divide-y divide-border text-sm">
              <CalcRow
                label={salesT("invoicedNet")}
                note={salesT("invoicesCount", { count: format.number(invoiced.invoices) })}
                value={format.money(invoiced.netSales)}
                strong
              />
              <CalcRow label={salesT("lessReturns")} value={format.money(invoiced.returns)} />
              <CalcRow label={salesT("addVat")} value={format.money(invoiced.tax)} />
              <CalcRow label={salesT("addTransport")} value={format.money(invoiced.transport)} />
              <CalcRow label={salesT("totalBilled")} value={format.money(invoiced.totalBilled)} strong />
              {invoiced.cost !== undefined && (
                <CalcRow label={salesT("lessCost")} value={format.money(invoiced.cost)} />
              )}
              {invoiced.profit !== undefined && (
                <CalcRow
                  label={salesT("grossProfit")}
                  note={
                    invoiced.grossMarginPercent != null
                      ? salesT("margin", { percent: format.number(invoiced.grossMarginPercent) })
                      : salesT("noMargin")
                  }
                  value={format.money(invoiced.profit)}
                  strong
                />
              )}
            </dl>
            {orders && orders.uninvoicedCount > 0 && (
              <p className="mt-3 rounded-lg bg-warning-soft px-3 py-2 text-xs text-warning sm:text-sm">
                {salesT("uninvoicedValue", {
                  count: format.number(orders.uninvoicedCount),
                  amount: format.money(orders.uninvoicedValue),
                })}
              </p>
            )}
          </Card>
        )}
      </div>

      {reconciliation && (
        <LedgerCheckCard
          title={ledgerT("title")}
          agrees={reconciliation.agrees}
          rows={reconciliation.rows}
          labelFor={(key) => ledgerLabels[key] ?? key}
        />
      )}

      <Card title={salesT("trendTitle")}>
        <TrendChart
          title={salesT("trendTitle")}
          points={monthly}
          series={series}
          truncated={chartPeriod.truncated}
        />
      </Card>
    </>
  );
}

function CalcRow({
  label,
  value,
  note,
  strong = false,
}: {
  label: string;
  value: string;
  note?: string;
  strong?: boolean;
}) {
  return (
    <div className={clsx("flex items-baseline justify-between gap-4 py-2", strong && "font-semibold")}>
      <dt className={strong ? "text-text" : "text-muted"}>
        {label}
        {note && <span className="ml-2 text-xs font-normal text-muted">({note})</span>}
      </dt>
      <dd className="numeric shrink-0 whitespace-nowrap">{value}</dd>
    </div>
  );
}

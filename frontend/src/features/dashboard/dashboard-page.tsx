import clsx from "clsx";
import { ChevronRight, Plus } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { type Column, DataTable } from "@/components/shared/data-table";
import { OrderStatusBadge } from "@/components/shared/order-status-badge";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useFormatters } from "@/lib/use-formatters";
import { SalesChart } from "./sales-chart";
import {
  alerts,
  balances,
  monthlyTotals,
  type RecentOrder,
  recentOrders,
  summary,
} from "./sample-data";

const quickActions = [
  { label: "newOrder", href: "/orders/new", permission: "orders.create" },
  { label: "receivePayment", href: "/payments/new", permission: "payments.create" },
  { label: "addExpense", href: "/accounts/new", permission: "accounts.create" },
  { label: "addProduction", href: "/production/new", permission: "production.create" },
] as const;

const stats = [
  { key: "sales", label: "monthlySales", permission: "payments.view" },
  { key: "collections", label: "monthlyCollections", permission: "payments.view" },
  { key: "outstandingDue", label: "outstandingDue", permission: "payments.view" },
  { key: "profit", label: "monthlyProfit", permission: "profit.view" },
] as const;

const alertLinks = [
  { key: "lowStock", href: "/inventory?low=true", permission: "inventory.view" },
  { key: "overduePayments", href: "/payments/dues?state=overdue", permission: "payments.view" },
  { key: "pendingOrders", href: "/orders?status=PENDING", permission: "orders.view" },
  { key: "pendingCheques", href: "/payments?status=PENDING_CLEARANCE", permission: "payments.view" },
] as const;

/** Renders on the server, so figures the user may not see never reach the browser. */
export function DashboardPage({ permissions }: { permissions: string[] }) {
  const t = useTranslations("Dashboard");
  const tableT = useTranslations("Table");
  const format = useFormatters();

  const allowed = (item: { permission: string }) => permissions.includes(item.permission);
  const actions = quickActions.filter(allowed);
  const visibleStats = stats.filter(allowed);
  const visibleAlerts = alertLinks.filter(allowed);
  const showSales = permissions.includes("payments.view");
  const showStockValue = permissions.includes("cost.view");
  const showCash = permissions.includes("accounts.view");
  const showBalances = showStockValue || showCash;

  const orderColumns: Column<RecentOrder>[] = [
    { key: "number", header: t("orderNumber"), cell: (row) => row.number },
    { key: "dealer", header: t("dealer"), cell: (row) => row.dealer },
    { key: "date", header: t("date"), cell: (row) => format.date(row.date) },
    { key: "status", header: t("status"), cell: (row) => <OrderStatusBadge status={row.status} /> },
    {
      key: "amount",
      header: t("amount"),
      align: "end",
      cell: (row) => format.money(row.amount),
    },
  ];

  return (
    <>
      <PageHeader
        title={t("title")}
        meta={<Badge>{t("sampleData")}</Badge>}
        actions={
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
            {actions.map((action, index) => (
              <ButtonLink
                key={action.label}
                href={action.href}
                variant={index === 0 ? "primary" : "secondary"}
              >
                {index === 0 && <Plus aria-hidden className="size-4 shrink-0" />}
                {t(action.label)}
              </ButtonLink>
            ))}
          </div>
        }
      />

      <div className="grid gap-4 xl:grid-cols-3">
        {visibleStats.length > 0 && (
          <div
            className={clsx(
              "grid grid-cols-1 gap-4 min-[22.5rem]:grid-cols-2 xl:col-span-3",
              visibleStats.length === 3 ? "lg:grid-cols-3" : "lg:grid-cols-4",
            )}
          >
            {visibleStats.map((stat) => (
              <StatCard
                key={stat.key}
                label={t(stat.label)}
                value={format.moneyWhole(summary[stat.key])}
                note={t("vsLastMonth", { change: format.change(summary[`${stat.key}Change`]) })}
              />
            ))}
          </div>
        )}

        {showSales && (
          <Card
            title={t("salesVsCollections")}
            action={<span className="text-sm text-muted">{t("lastSixMonths")}</span>}
            className="xl:col-span-2"
          >
            <SalesChart data={monthlyTotals} />
          </Card>
        )}

        <Card title={t("needsAttention")}>
          <ul className="divide-y divide-border">
            {visibleAlerts.map((alert) => (
              <li key={alert.key}>
                <Link
                  href={alert.href}
                  className="-mx-2 flex min-h-13 items-center gap-3 rounded-lg px-2 hover:bg-surface-hover"
                >
                  <span className="min-w-8 text-xl font-semibold">
                    {format.number(alerts[alert.key])}
                  </span>
                  <span className="min-w-0 flex-1 text-sm">{t(alert.key)}</span>
                  <ChevronRight aria-hidden className="size-4 shrink-0 text-muted" />
                </Link>
              </li>
            ))}
          </ul>
        </Card>

        <Card
          title={t("recentOrders")}
          action={
            <Link
              href="/orders"
              className="-my-2 flex min-h-11 items-center text-sm font-medium text-primary hover:underline"
            >
              {t("viewAll")}
            </Link>
          }
          className={showSales && !showBalances ? "xl:col-span-3" : "xl:col-span-2"}
        >
          <DataTable
            caption={t("recentOrders")}
            columns={orderColumns}
            rows={recentOrders}
            rowKey={(row) => row.number}
            emptyText={tableT("empty")}
          />
        </Card>

        {showBalances && (
          <div className="grid content-start gap-4 sm:grid-cols-2 xl:grid-cols-1">
            {showStockValue && (
              <BalanceCard
                title={t("stockValue")}
                items={["rawMaterials", "emptyBuckets", "finishedGoods"]}
              />
            )}
            {showCash && <BalanceCard title={t("cashAndBank")} items={["cash", "bank"]} />}
          </div>
        )}
      </div>
    </>
  );
}

function BalanceCard({ title, items }: { title: string; items: (keyof typeof balances)[] }) {
  const t = useTranslations("Dashboard");
  const format = useFormatters();

  return (
    <Card title={title}>
      <dl className="space-y-2 text-sm">
        {items.map((item) => (
          <div key={item} className="flex items-baseline justify-between gap-4">
            <dt className="text-muted">{t(item)}</dt>
            <dd className="numeric font-medium">{format.moneyWhole(balances[item])}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

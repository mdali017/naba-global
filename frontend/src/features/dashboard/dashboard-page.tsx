"use client";

import clsx from "clsx";
import Decimal from "decimal.js";
import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { Fragment, type ReactNode } from "react";
import { type Column, DataTable } from "@/components/shared/data-table";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { StatCard } from "@/components/shared/stat-card";
import { TextLink } from "@/components/shared/text-link";
import { TwoLines } from "@/components/shared/two-lines";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { TrendChart } from "@/features/finance-reports/trend-chart";
import { NoticeList } from "@/features/notifications/notice-list";
import type { Order } from "@/features/orders/api";
import { OrderStatusBadge } from "@/features/orders/order-status-badge";
import { endOfMonth } from "@/lib/dates";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import { useListParams } from "@/lib/use-list-params";
import { type Dashboard, useDashboard } from "./api";
import { MonthChart } from "./month-chart";
import { PeriodFilter } from "./period-filter";

const quickActions = [
  { label: "newOrder", href: "/orders/new", needs: ["orders.create"] },
  { label: "addExpense", href: "/finance/expenses", needs: ["accounts.create"] },
  { label: "newPurchase", href: "/purchase-orders", needs: ["purchaseOrders.create", "cost.view"] },
  { label: "salaryPayments", href: "/salary-payments", needs: ["salaryPayments.view"] },
] as const;

/** Figures of a period. The others are how things are now. */
const periodPermissions = ["invoices.view", "payments.view", "profit.view"];

/** The business at a glance: only what this user may see, and may do. */
export function DashboardPage() {
  const t = useTranslations("Dashboard");
  const format = useFormatters();
  const { permissions } = useSession();
  const may = (permission: string) => permissions.includes(permission);
  const [params, change] = useListParams();
  const seesFigures = may("dashboard.view");
  const dashboard = useDashboard(params, seesFigures);
  const { data } = dashboard;
  const actions = quickActions.filter(({ needs }) => needs.every(may));

  return (
    <>
      <PageHeader
        title={t("title")}
        meta={
          data && (
            <p className="flex flex-wrap gap-x-4 text-sm">
              {data.dealers !== undefined && (
                <TextLink href="/dealers?status=active">
                  {t("dealers", { count: format.number(data.dealers) })}
                </TextLink>
              )}
              {data.products !== undefined && (
                <TextLink href="/products?status=active">
                  {t("products", { count: format.number(data.products) })}
                </TextLink>
              )}
            </p>
          )
        }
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
      {seesFigures ? (
        <>
          {periodPermissions.some(may) && (
            <PeriodFilter params={params} change={change} days={data} />
          )}
          <QueryState query={dashboard}>
            {(figures) => (
              <div
                aria-busy={dashboard.isPlaceholderData}
                className={clsx("transition-opacity", dashboard.isPlaceholderData && "opacity-60")}
              >
                <Figures figures={figures} />
              </div>
            )}
          </QueryState>
        </>
      ) : (
        <Attention />
      )}
    </>
  );
}

/** Where to read more about a figure: the active Finance page, or a list for users without reports. */
function useDetails({ from, to }: Dashboard) {
  const { permissions } = useSession();
  const days = `from=${from}&to=${to}`;
  return {
    seesReports: permissions.includes("reports.view"),
    days,
  };
}

function Figures({ figures }: { figures: Dashboard }) {
  const t = useTranslations("Dashboard");
  const { sales, collections, months, orderMonthly, netProfit, stock, money, orders } = figures;
  const { seesReports } = useDetails(figures);
  const { days } = useDetails(figures);
  const range = `from=${months[0]!.month}&to=${endOfMonth(figures.to)}`;
  const report = (href: string) =>
    seesReports && <span className="text-sm"><TextLink href={href}>{t("report")}</TextLink></span>;

  const wide: ReactNode[] = [];
  if (orderMonthly && orderMonthly.length > 0) {
    wide.push(
      <Card
        title={t("salesAndCollections")}
        action={report(`/finance/sales-report?${range}`)}
        className="h-full"
      >
        <TrendChart
          title={t("salesAndCollections")}
          points={orderMonthly}
          series={[
            { key: "orderSales", label: t("orderSales"), color: "c1", kind: "money" },
            { key: "paid", label: t("collected"), color: "c2", kind: "money" },
          ]}
        />
      </Card>,
    );
  } else if (sales && collections) {
    wide.push(
      <Card
        title={t("salesAndCollections")}
        action={report(`/reports/sales?by=month&${range}`)}
        className="h-full"
      >
        <MonthChart
          title={t("salesAndCollections")}
          months={months}
          series={[
            { key: "sales", label: t("netSales"), color: "earned" },
            { key: "collections", label: t("collections"), color: "collected" },
          ]}
        />
      </Card>,
    );
  }

  if (netProfit && orderMonthly && orderMonthly.length > 0) {
    wide.push(
      <Card
        title={t("profitAndExpenses")}
        action={report(`/finance/net-profit?${range}`)}
        className="h-full"
      >
        <TrendChart
          title={t("profitAndExpenses")}
          points={orderMonthly}
          series={[
            { key: "salesProfit", label: t("salesProfit"), color: "c1", kind: "money" },
            { key: "expenses", label: t("expenses"), color: "c2", kind: "money" },
            { key: "netProfit", label: t("profit"), color: "c3", kind: "money" },
          ]}
        />
      </Card>,
    );
  } else if (figures.result) {
    wide.push(
      <Card
        title={t("incomeAndExpenses")}
        action={report(`/reports/income-expense?by=month&${range}`)}
        className="h-full"
      >
        <MonthChart
          title={t("incomeAndExpenses")}
          months={months}
          series={[
            { key: "income", label: t("income"), color: "earned" },
            { key: "expense", label: t("expenses"), color: "spent" },
          ]}
        />
      </Card>,
    );
  }

  if (orders) wide.push(<RecentOrders orders={orders} />);

  const balances = (stock || money) && (
    <div key="balances" className="grid h-full content-start gap-4 sm:grid-cols-2 xl:grid-cols-1">
      {stock && <StockCard stock={stock} />}
      {money && <MoneyCard money={money} days={days} />}
    </div>
  );
  const narrow = [<Attention key="attention" />, balances].filter(Boolean);
  const beside = wide.length === 1 ? [<div key="all" className="space-y-4">{narrow}</div>] : narrow;

  return (
    <div className="space-y-4">
      <Headline figures={figures} />
      <div className="grid gap-4 xl:grid-cols-3">
        {Array.from({ length: Math.max(wide.length, beside.length) }, (_, index) => (
          <Fragment key={index}>
            {wide[index] && (
              <div className={clsx("min-w-0", beside[index] ? "xl:col-span-2" : "xl:col-span-3")}>
                {wide[index]}
              </div>
            )}
            {beside[index] && (
              <div className={clsx("min-w-0", index === 0 && "max-xl:order-first")}>
                {beside[index]}
              </div>
            )}
          </Fragment>
        ))}
      </div>
    </div>
  );
}

/** The key figures an owner checks first, aligned with Sales profit, Expenses, and Net profit. */
function Headline({ figures }: { figures: Dashboard }) {
  const t = useTranslations("Dashboard");
  const format = useFormatters();
  const { seesReports, days } = useDetails(figures);
  const { orderSales, netProfit, sales, collections, dues, result } = figures;

  const cards = orderSales
    ? [
        {
          label: t("orderSales"),
          value: orderSales.total,
          notes: [
            t("today", { amount: format.money(orderSales.today) }),
            t("orderSplit", {
              count: format.number(orderSales.count),
              processing: format.number(orderSales.processingCount),
            }),
          ],
          href: seesReports ? `/finance/sales-report?${days}` : `/orders?${days}`,
        },
        ...(orderSales.salesProfit !== undefined
          ? [
              {
                label: t("salesProfit"),
                value: orderSales.salesProfit,
                notes: [
                  t("orderedQty", { qty: format.number(orderSales.orderedQty) }),
                  ...(orderSales.productionCost !== undefined
                    ? [t("costOf", { amount: format.money(orderSales.productionCost) })]
                    : []),
                ],
                href: seesReports ? `/finance/sales-report?${days}` : `/orders?${days}`,
              },
            ]
          : collections
            ? [
                {
                  label: t("collections"),
                  value: collections.received,
                  notes: [t("today", { amount: format.money(collections.today) })],
                  href: `/payments?${days}`,
                },
              ]
            : []),
        ...(netProfit
          ? [
              {
                label: t("totalExpenses"),
                value: netProfit.totalExpenses,
                notes: [
                  t("officeOf", { amount: format.money(netProfit.officeExpenses) }),
                  t("salariesOf", { amount: format.money(netProfit.salaries) }),
                ],
                href: `/finance/expenses?${days}`,
              },
              {
                label: new Decimal(netProfit.netProfit).isNegative() ? t("netLoss") : t("profit"),
                value: netProfit.netProfit,
                notes: [
                  netProfit.netMarginPercent != null
                    ? t("marginOf", { percent: format.number(netProfit.netMarginPercent) })
                    : t("noSales"),
                ],
                href: `/finance/net-profit?${days}`,
              },
            ]
          : []),
        {
          label: t("orderDue"),
          value: orderSales.due,
          notes: [
            t("paidOf", { amount: format.money(orderSales.paid) }),
            t("processingOnly", { count: format.number(orderSales.processingCount) }),
          ],
          href: "/orders?status=PROCESSING",
        },
      ]
    : [
        sales && {
          label: t("netSales"),
          value: sales.net,
          notes: [t("today", { amount: format.money(sales.today) })],
          href: seesReports ? `/reports/sales?${days}` : `/invoices?${days}`,
        },
        collections && {
          label: t("collections"),
          value: collections.received,
          notes: [t("today", { amount: format.money(collections.today) })],
          href: seesReports ? `/reports/collections?${days}` : `/payments?${days}`,
        },
        dues && {
          label: t("due"),
          value: dues.due,
          notes: [
            t("overdue", { amount: format.money(dues.overdue) }),
            t("advances", { amount: format.money(dues.advance) }),
          ],
          href: seesReports ? "/reports/dues" : "/payments/dues",
        },
        result && {
          label: t("profit"),
          value: result.profit,
          notes: [
            t("incomeOf", { amount: format.money(result.income) }),
            t("expensesOf", { amount: format.money(result.expense) }),
          ],
          href: `/finance/net-profit?${days}`,
        },
      ].filter((card) => card !== undefined);

  if (cards.length === 0) return null;
  const longest = Math.max(...cards.map(({ value }) => format.money(value).length));

  return (
    <div className="@container">
      <div
        className={clsx(
          "grid grid-cols-1 gap-4 min-[22.5rem]:grid-cols-2",
          cards.length >= 5
            ? "@xl:grid-cols-3 @4xl:grid-cols-5"
            : cards.length === 3
              ? "@xl:grid-cols-3"
              : "@3xl:grid-cols-4",
        )}
      >
        {cards.map(({ label, value, notes, href }) => (
          <StatCard
            key={label}
            label={label}
            value={format.money(value)}
            oneLineFor={longest}
            href={href}
            note={notes.map((note) => (
              <span key={note} className="block">
                {note}
              </span>
            ))}
          />
        ))}
      </div>
    </div>
  );
}

function Attention() {
  const t = useTranslations("Notices");
  return (
    <Card title={t("attention")} className="h-full">
      <NoticeList />
    </Card>
  );
}

function StockCard({ stock }: { stock: NonNullable<Dashboard["stock"]> }) {
  const t = useTranslations("Dashboard");
  const format = useFormatters();
  return (
    <Card title={t("stock")}>
      {stock.length === 0 && <p className="text-sm text-muted">{t("noStock")}</p>}
      <dl className="divide-y divide-border text-sm">
        {stock.map(({ type, quantities, value }) => {
          const amounts = quantities
            .map(({ quantity, unit }) => `${format.number(quantity)} ${unit}`)
            .join(" · ");
          return (
            <div key={type} className="flex items-baseline justify-between gap-4 py-1.5">
              <dt>
                <TextLink href={`/inventory?type=${type}`}>{t(`stockOf.${type}`)}</TextLink>
              </dt>
              <dd className="numeric min-w-0 text-right">
                {value && <span className="block font-medium">{format.money(value)}</span>}
                <span className={value ? "block text-muted" : "font-medium"}>{amounts}</span>
              </dd>
            </div>
          );
        })}
      </dl>
    </Card>
  );
}

function MoneyCard({ money, days }: { money: NonNullable<Dashboard["money"]>; days: string }) {
  const t = useTranslations("Dashboard");
  const format = useFormatters();
  return (
    <Card title={t("cashAndBank")}>
      <dl className="divide-y divide-border text-sm">
        {money.map(({ id, name, balance }) => (
          <div key={id} className="flex items-baseline justify-between gap-4 py-1.5">
            <dt className="min-w-0 wrap-anywhere">
              <TextLink href={`/accounts/book?account=${id}&${days}`}>{name}</TextLink>
            </dt>
            <dd className="numeric font-medium">{format.money(balance)}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

function RecentOrders({ orders }: { orders: Order[] }) {
  const t = useTranslations("Dashboard");
  const ordersT = useTranslations("Orders");
  const documentT = useTranslations("Documents");
  const usersT = useTranslations("Users");
  const tableT = useTranslations("Table");
  const format = useFormatters();
  const columns: Column<Order>[] = [
    {
      key: "number",
      header: documentT("number"),
      nowrap: true,
      cell: (row) => (
        <TwoLines
          first={<TextLink href={`/orders/${row.id}`}>{row.number}</TextLink>}
          second={row.dealer.name}
        />
      ),
    },
    {
      key: "products",
      header: ordersT("products"),
      cell: (row) => {
        if (!row.lines || row.lines.length === 0) return "–";
        const first = row.lines[0]!;
        const extra = row.lines.length - 1;
        const qty = `${format.number(first.quantity)} ${first.unit.name}`;
        return (
          <TwoLines
            first={first.item.name}
            second={extra > 0 ? `${qty} · ${ordersT("moreItems", { count: format.number(extra) })}` : qty}
          />
        );
      },
    },
    { key: "date", header: documentT("date"), nowrap: true, cell: (row) => format.date(row.date) },
    {
      key: "status",
      header: usersT("status"),
      nowrap: true,
      cell: (row) => <OrderStatusBadge status={row.displayStatus} />,
    },
    {
      key: "total",
      header: documentT("total"),
      align: "end",
      nowrap: true,
      cell: (row) => format.money(row.total),
    },
    {
      key: "due",
      header: ordersT("dueColumn"),
      align: "end",
      nowrap: true,
      cell: (row) => (
        <span
          className={
            row.displayStatus === "CANCELLED"
              ? "text-muted"
              : new Decimal(row.dueAmount).gt(0)
                ? "text-danger"
                : undefined
          }
        >
          {format.money(row.dueAmount)}
        </span>
      ),
    },
  ];
  return (
    <Card
      title={t("recentOrders")}
      action={<span className="text-sm"><TextLink href="/orders">{t("viewAll")}</TextLink></span>}
      className="h-full"
    >
      <DataTable
        caption={t("recentOrders")}
        columns={columns}
        rows={orders}
        rowKey={(row) => row.id}
        emptyText={tableT("empty")}
      />
    </Card>
  );
}

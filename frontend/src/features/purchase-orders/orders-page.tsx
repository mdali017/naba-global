"use client";

import Decimal from "decimal.js";
import { Banknote, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { type Column, DataTable } from "@/components/shared/data-table";
import { ActionBar } from "@/components/shared/document-actions";
import { ExportButton } from "@/components/shared/export-button";
import { FilterBar } from "@/components/shared/filter-bar";
import { ListPanel } from "@/components/shared/list-panel";
import { OpenLink } from "@/components/shared/open-link";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { TwoLines } from "@/components/shared/two-lines";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SelectField } from "@/components/ui/select-field";
import { TextField } from "@/components/ui/text-field";
import { SupplierFilter } from "@/features/suppliers/supplier-select";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import { useListParams } from "@/lib/use-list-params";
import {
  type PurchaseOrder,
  type PurchasePaymentStatus,
  purchaseOrdersApi,
  purchasePaymentStatuses,
  usePurchaseSummary,
} from "./api";
import { NewPurchaseModal, PayPurchaseModal } from "./purchase-modals";

const paymentTones: Record<PurchasePaymentStatus, "success" | "warning" | "danger" | "neutral"> = {
  PAID: "success",
  PARTIAL: "warning",
  DUE: "danger",
  CANCELLED: "neutral",
};

const iconButtonClass =
  "inline-flex size-11 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-text transition-colors hover:bg-surface-hover disabled:opacity-60 lg:size-9";

export function OrdersPage() {
  const t = useTranslations("PurchaseOrders");
  const documentT = useTranslations("Documents");
  const navT = useTranslations("Nav");
  const listT = useTranslations("List");
  const tableT = useTranslations("Table");
  const usersT = useTranslations("Users");
  const format = useFormatters();
  const { permissions } = useSession();
  const list = useListParams();
  const [params, change] = list;
  const seesCost = permissions.includes("cost.view");
  const mayCreate = permissions.includes("purchaseOrders.create") && seesCost;
  const mayPay = permissions.includes("supplierPayments.create") && seesCost;
  const exportPath = purchaseOrdersApi.useExportPath(params);
  const purchases = purchaseOrdersApi.useList(params);
  const summary = usePurchaseSummary(params, seesCost);
  const [createOpen, setCreateOpen] = useState(false);
  const [paying, setPaying] = useState<PurchaseOrder | null>(null);
  const offset = purchases.data ? (purchases.data.page - 1) * purchases.data.pageSize : 0;
  const activeFilters = ["search", "paymentStatus", "status", "supplierId", "from", "to", "open"];

  const columns: Column<PurchaseOrder>[] = [
    {
      key: "serial",
      header: tableT("serial"),
      nowrap: true,
      cell: (_, index) => format.number(offset + index + 1),
    },
    {
      key: "number",
      header: documentT("number"),
      nowrap: true,
      cell: (row) => <TwoLines first={row.number} second={row.supplier.name} />,
    },
    {
      key: "products",
      header: t("products"),
      cell: (row) => {
        if (row.lines.length === 0) return "–";
        const first = row.lines[0]!;
        const extra = row.lines.length - 1;
        const qtyText = `${format.number(first.quantity)} ${first.unit.name}`;
        const second =
          extra > 0 ? `${qtyText} · ${t("moreItems", { count: format.number(extra) })}` : qtyText;
        const tooltip = row.lines
          .map((line) => `${line.item.name} (${format.number(line.quantity)} ${line.unit.name})`)
          .join(", ");
        return (
          <div title={tooltip} className="max-w-60">
            <TwoLines first={first.item.name} second={second} />
          </div>
        );
      },
    },
    { key: "date", header: documentT("date"), nowrap: true, cell: (row) => format.date(row.date) },
    {
      key: "status",
      header: usersT("status"),
      nowrap: true,
      cell: (row) => (
        <Badge tone={paymentTones[row.paymentStatus]}>
          {t(`paymentStatus.${row.paymentStatus}`)}
        </Badge>
      ),
    },
    ...(seesCost
      ? [
          {
            key: "total",
            header: documentT("total"),
            align: "end" as const,
            nowrap: true,
            cell: (row: PurchaseOrder) => (row.total ? format.money(row.total) : "–"),
          },
          {
            key: "paid",
            header: t("paidColumn"),
            align: "end" as const,
            nowrap: true,
            cell: (row: PurchaseOrder) => {
              if (!row.paidAmount) return "–";
              const positive = new Decimal(row.paidAmount).gt(0);
              return (
                <span
                  className={
                    row.paymentStatus === "CANCELLED"
                      ? "text-muted"
                      : positive
                        ? "text-success"
                        : undefined
                  }
                >
                  {format.money(row.paidAmount)}
                </span>
              );
            },
          },
          {
            key: "due",
            header: t("dueColumn"),
            align: "end" as const,
            nowrap: true,
            cell: (row: PurchaseOrder) => {
              if (!row.dueAmount) return "–";
              const positive = new Decimal(row.dueAmount).gt(0);
              return (
                <span
                  className={
                    row.paymentStatus === "CANCELLED"
                      ? "text-muted"
                      : positive
                        ? "text-danger"
                        : undefined
                  }
                >
                  {format.money(row.dueAmount)}
                </span>
              );
            },
          },
        ]
      : []),
    {
      key: "actions",
      header: usersT("actions"),
      align: "end",
      nowrap: true,
      cell: (row) => {
        const canPayRow =
          mayPay &&
          row.hasBill &&
          row.paymentStatus !== "CANCELLED" &&
          row.dueAmount !== undefined &&
          new Decimal(row.dueAmount).gt(0);
        return (
          <div className="inline-flex items-center justify-end gap-1.5">
            {canPayRow && (
              <button
                type="button"
                className={iconButtonClass}
                aria-label={t("payFor", { number: row.number })}
                title={t("recordPayment")}
                onClick={() => setPaying(row)}
              >
                <Banknote aria-hidden className="size-4" />
              </button>
            )}
            <OpenLink href={`/purchase-orders/${row.id}`} name={row.number} />
          </div>
        );
      },
    },
  ];

  return (
    <>
      <PageHeader
        title={navT("purchase")}
        actions={
          <ActionBar>
            {permissions.includes("purchaseOrders.export") && (
              <ExportButton path={exportPath} name="purchases" />
            )}
            {mayCreate && (
              <Button onClick={() => setCreateOpen(true)}>
                <Plus aria-hidden className="size-4" />
                {t("newPurchase")}
              </Button>
            )}
          </ActionBar>
        }
      />
      {seesCost && summary.data && (() => {
        const s = summary.data;
        const activeCount = s.paidCount + s.partialCount + s.dueCount;
        const cards = [
          {
            label: t("stats.totalPurchases"),
            value: format.number(s.totalPurchases),
            note: t("stats.statusMix", {
              paid: format.number(s.paidCount),
              due: format.number(s.purchasesWithDueCount),
            }),
          },
          {
            label: t("stats.purchaseAmount"),
            value: format.money(s.totalAmount),
            note: t("stats.activeCount", { count: format.number(activeCount) }),
          },
          {
            label: t("stats.totalPaid"),
            value: format.money(s.totalPaid),
            note:
              s.paidPercent != null
                ? t("stats.paidPct", { percent: format.number(s.paidPercent) })
                : t("stats.noPurchases"),
          },
          {
            label: t("stats.totalDue"),
            value: format.money(s.totalDue),
            note: t("stats.purchasesWithDue", { count: format.number(s.purchasesWithDueCount) }),
          },
        ];
        const longest = Math.max(...cards.map((card) => card.value.length));
        return (
          <div className="mb-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
            {cards.map((card) => (
              <StatCard key={card.label} {...card} oneLineFor={longest} />
            ))}
          </div>
        );
      })()}
      <ListPanel
        label={navT("purchase")}
        query={purchases}
        onPage={(page) => change({ page: String(page) })}
        filtered={activeFilters.some((name) => params.has(name))}
        onClear={() => change(Object.fromEntries(activeFilters.map((name) => [name, ""])))}
        filters={
          <FilterBar
            search={params.get("search") ?? ""}
            searchHint={t("searchHint")}
            onSearch={(search) => change({ search })}
          >
            <SelectField
              label={usersT("status")}
              value={params.get("paymentStatus") ?? ""}
              onChange={(event) => change({ paymentStatus: event.target.value })}
              options={[
                { value: "", label: listT("all") },
                ...purchasePaymentStatuses.map((status) => ({
                  value: status,
                  label: t(`paymentStatus.${status}`),
                })),
              ]}
            />
            <SupplierFilter
              value={params.get("supplierId") ?? ""}
              onChange={(supplierId) => change({ supplierId })}
            />
            <TextField
              label={listT("from")}
              type="date"
              value={params.get("from") ?? ""}
              max={params.get("to") ?? undefined}
              onChange={(event) => change({ from: event.target.value })}
            />
            <TextField
              label={listT("to")}
              type="date"
              value={params.get("to") ?? ""}
              min={params.get("from") ?? undefined}
              onChange={(event) => change({ to: event.target.value })}
            />
            <SelectField
              label={listT("sortBy")}
              value={params.get("order") ?? "desc"}
              onChange={(event) => change({ order: event.target.value })}
              options={[
                { value: "desc", label: usersT("sort.createdAt:desc") },
                { value: "asc", label: usersT("sort.createdAt:asc") },
              ]}
            />
          </FilterBar>
        }
      >
        {(rows) => (
          <DataTable
            caption={navT("purchase")}
            columns={columns}
            rows={rows}
            rowKey={(row) => row.id}
          />
        )}
      </ListPanel>
      {createOpen && <NewPurchaseModal onClose={() => setCreateOpen(false)} />}
      {paying && <PayPurchaseModal purchase={paying} onClose={() => setPaying(null)} />}
    </>
  );
}

"use client";

import clsx from "clsx";
import { useTranslations } from "next-intl";
import { type Column, DataTable } from "@/components/shared/data-table";
import { Filters } from "@/components/shared/filter-bar";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { QueryState } from "@/components/shared/query-state";
import { StatCard } from "@/components/shared/stat-card";
import { TextLink } from "@/components/shared/text-link";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { TextField } from "@/components/ui/text-field";
import { useSession } from "@/lib/session-context";
import type { AmountText } from "@/lib/formatters";
import { useFormatters } from "@/lib/use-formatters";
import { useListParams } from "@/lib/use-list-params";
import { type Movement, type StockCard, useStockCard } from "./api";

/** Where a movement comes from, and who may look there. */
const sources: Record<string, { path: string; permission: string }> = {
  goodsReceipt: { path: "/goods-receipts", permission: "goodsReceipts.view" },
  purchaseReturn: { path: "/goods-receipts/returns", permission: "goodsReceipts.view" },
  stockAdjustment: { path: "/inventory/adjustments", permission: "inventory.view" },
  production: { path: "/production", permission: "production.view" },
  challan: { path: "/deliveries", permission: "deliveries.view" },
  creditNote: { path: "/returns", permission: "returns.view" },
};

export function StockCardPage({ id }: { id: string }) {
  const t = useTranslations("Inventory");
  const productsT = useTranslations("Products");
  const listT = useTranslations("List");
  const [params, change] = useListParams();
  const query = useStockCard(id, params);
  const { permissions } = useSession();

  return (
    <>
      <PageHeader
        title={query.data?.card.item.name ?? t("card")}
        actions={
          permissions.includes("products.view") && (
            <ButtonLink variant="secondary" href={`/products/${id}`}>
              {productsT("product")}
            </ButtonLink>
          )
        }
      />
      <QueryState query={query}>
        {({ card, ...page }) => (
          <div className="space-y-4">
            <Now card={card} />
            <Card title={t("card")}>
              <Filters>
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
              </Filters>
              <div
                aria-busy={query.isPlaceholderData}
                className={clsx("transition-opacity", query.isPlaceholderData && "opacity-60")}
              >
                <Period card={card} />
                <Movements card={card} />
                <Pagination
                  data={{ rows: card.movements, ...page }}
                  onPage={(number) => change({ page: String(number) })}
                />
              </div>
            </Card>
          </div>
        )}
      </QueryState>
    </>
  );
}

function Now({ card }: { card: StockCard }) {
  const t = useTranslations("Inventory");
  const productsT = useTranslations("Products");
  const format = useFormatters();
  const { stock, unit, minStock, sku } = card.item;
  const amount = (value: AmountText) => `${format.number(value)} ${unit.name}`;
  return (
    <div className="grid grid-cols-1 gap-4 min-[22.5rem]:grid-cols-2 xl:grid-cols-4">
      <StatCard label={productsT("inStock")} value={amount(stock.quantity)} note={sku} />
      <StatCard label={productsT("reserved")} value={amount(stock.reserved)} />
      <StatCard label={productsT("available")} value={amount(stock.available)} />
      <StatCard label={t("minimum")} value={amount(minStock)} />
    </div>
  );
}

function Period({ card }: { card: StockCard }) {
  const t = useTranslations("Inventory");
  const format = useFormatters();
  const { opening, stockIn, stockOut, closing, closingValue } = card;
  const entries: [string, string][] = [
    [t("opening"), format.number(opening)],
    [t("in"), format.number(stockIn)],
    [t("out"), format.number(stockOut)],
    [t("closing"), format.number(closing)],
  ];
  if (closingValue) entries.push([t("closingValue"), format.money(closingValue)]);
  return (
    <dl className="mb-5 grid grid-cols-2 gap-3 rounded-lg bg-neutral-soft p-3 text-sm sm:grid-cols-5">
      {entries.map(([label, value]) => (
        <div key={label}>
          <dt className="text-muted">{label}</dt>
          <dd className="numeric font-medium">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Movements({ card }: { card: StockCard }) {
  const t = useTranslations("Inventory");
  const kindT = useTranslations("MovementKinds");
  const documentT = useTranslations("Documents");
  const tableT = useTranslations("Table");
  const format = useFormatters();
  const { permissions } = useSession();

  function sourceOf({ sourceType, sourceId, sourceNumber }: Movement) {
    const source = sources[sourceType];
    if (!source || !sourceId || !permissions.includes(source.permission)) return sourceNumber ?? "–";
    return <TextLink href={`${source.path}/${sourceId}`}>{sourceNumber}</TextLink>;
  }
  const signed = (value: AmountText) =>
    `${Number(value) > 0 ? "+" : ""}${format.number(value)}`;

  const columns: Column<Movement>[] = [
    { key: "date", header: documentT("date"), nowrap: true, cell: (row) => format.date(row.date) },
    {
      key: "kind",
      header: t("what"),
      cell: (row) => {
        const kind = kindT.has(row.kind as "receipt") ? kindT(row.kind as "receipt") : row.kind;
        return row.isReversal ? t("reversalOf", { kind }) : kind;
      },
    },
    { key: "source", header: t("source"), cell: sourceOf },
    { key: "quantity", header: documentT("quantity"), align: "end", cell: (row) => signed(row.quantity) },
    {
      key: "balance",
      header: t("balance"),
      align: "end",
      cell: (row) => format.number(row.balance),
    },
  ];
  if (card.closingValue) {
    columns.push(
      { key: "value", header: t("value"), align: "end", cell: (row) => format.money(row.value!) },
      {
        key: "balanceValue",
        header: t("balanceValue"),
        align: "end",
        cell: (row) => format.money(row.balanceValue!),
      },
    );
  }
  return (
    <DataTable
      caption={t("card")}
      columns={columns}
      rows={card.movements}
      rowKey={(row) => row.id}
      emptyText={tableT("empty")}
    />
  );
}

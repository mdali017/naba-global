"use client";

import { useLocale, useTranslations } from "next-intl";
import { useId, useMemo, useState } from "react";
import { ActiveBadge } from "@/components/shared/active-badge";
import { useBalanceText } from "@/components/shared/balance";
import { type Column, DataTable } from "@/components/shared/data-table";
import { FilterBar } from "@/components/shared/filter-bar";
import { FormDialogContext } from "@/components/shared/form-dialog";
import { ListActions } from "@/components/shared/list-actions";
import { ListPanel } from "@/components/shared/list-panel";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { DeleteRecordModal, RowActions } from "@/components/shared/row-actions";
import { StatCard } from "@/components/shared/stat-card";
import { StatusSortFilters } from "@/components/shared/status-sort-filters";
import { TwoLines } from "@/components/shared/two-lines";
import { Alert } from "@/components/ui/alert";
import { Button, ButtonLink } from "@/components/ui/button";
import { FormActions, Modal } from "@/components/ui/modal";
import { SelectField } from "@/components/ui/select-field";
import { useSession } from "@/lib/session-context";
import { useApiErrorText } from "@/lib/use-api-error-text";
import { useFormatters } from "@/lib/use-formatters";
import { useListParams } from "@/lib/use-list-params";
import { type Dealer, dealersApi, type Division, useDealersSummary, usePlaces } from "./api";
import { DealerForm } from "./dealer-page";

const filters = ["search", "status", "division", "district"];

export function DealersPage() {
  const t = useTranslations("Dealers");
  const navT = useTranslations("Nav");
  const listT = useTranslations("List");
  const tableT = useTranslations("Table");
  const usersT = useTranslations("Users");
  const locale = useLocale();
  const format = useFormatters();
  const balanceText = useBalanceText("dealers");
  const { permissions } = useSession();
  const editable = permissions.includes("dealers.create");
  const remove = dealersApi.useRemove();
  const [params, change] = useListParams();
  const [viewing, setViewing] = useState<Dealer | null>(null);
  const [editing, setEditing] = useState<Dealer | null>(null);
  const [deleting, setDeleting] = useState<Dealer | null>(null);
  const dealers = dealersApi.useList(params);
  const summary = useDealersSummary(params);
  const offset = dealers.data ? (dealers.data.page - 1) * dealers.data.pageSize : 0;
  const exportPath = dealersApi.useExportPath(params);
  const { data: places = [] } = usePlaces();
  const division = places.find(({ code }) => code === params.get("division"));

  const openDelete = (row: Dealer) => {
    remove.reset();
    setDeleting(row);
  };
  const closeDelete = () => {
    remove.reset();
    setDeleting(null);
  };

  const districtName = (dealer: Dealer) =>
    places
      .find(({ code }) => code === dealer.division)
      ?.districts.find(({ code }) => code === dealer.district)?.[locale];

  const columns: Column<Dealer>[] = [
    {
      key: "serial",
      header: tableT("serial"),
      nowrap: true,
      cell: (_, index) => format.number(offset + index + 1),
    },
    {
      key: "name",
      header: t("name"),
      cell: (row) => (
        <TwoLines first={row.name} second={[row.code, row.mobile].filter(Boolean).join(" · ")} />
      ),
    },
    {
      key: "place",
      header: t("place"),
      cell: (row) => (
        <TwoLines first={districtName(row) ?? "–"} second={row.territory?.name} />
      ),
    },
    {
      key: "orders",
      header: t("orders"),
      align: "end",
      cell: (row) => format.number(row.orderCount),
    },
    {
      key: "totalAmount",
      header: t("totalAmount"),
      align: "end",
      cell: (row) => format.money(row.totalAmount),
    },
    {
      key: "paidAmount",
      header: t("paidAmount"),
      align: "end",
      cell: (row) => (
        <span className={Number(row.paidAmount) > 0 ? "text-success" : undefined}>
          {format.money(row.paidAmount)}
        </span>
      ),
    },
    {
      key: "dueAmount",
      header: t("dueAmount"),
      align: "end",
      cell: (row) => (
        <span className={Number(row.dueAmount) > 0 ? "font-medium text-danger" : undefined}>
          {format.money(row.dueAmount)}
        </span>
      ),
    },
    {
      key: "balance",
      header: t("balance"),
      align: "end",
      cell: (row) => {
        const { label, amount } = balanceText(row.balance);
        return <TwoLines first={amount} second={label} />;
      },
    },
    {
      key: "status",
      header: usersT("status"),
      cell: (row) => <ActiveBadge active={row.isActive} />,
    },
    {
      key: "actions",
      header: usersT("actions"),
      align: "end",
      cell: (row) => (
        <RowActions
          name={row.name}
          onView={() => setViewing(row)}
          onEdit={editable ? () => setEditing(row) : undefined}
          onDelete={editable ? () => openDelete(row) : undefined}
        />
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title={navT("dealers")}
        actions={
          <ListActions
            module="dealers"
            title={t("importTitle")}
            addLabel={t("add")}
            exportPath={exportPath}
          />
        }
      />
      {summary.data && (() => {
        const s = summary.data;
        const cards = [
          {
            label: t("stats.totalDealers"),
            value: format.number(s.totalDealers),
            note: t("stats.activeInactive", {
              active: format.number(s.activeCount),
              inactive: format.number(s.inactiveCount),
            }),
          },
          {
            label: t("stats.totalAmount"),
            value: format.money(s.totalAmount),
            note: t("stats.ordersCount", { count: format.number(s.totalOrders) }),
          },
          {
            label: t("stats.totalPaid"),
            value: format.money(s.totalPaid),
            note:
              s.collectedPercent != null
                ? t("stats.collectedPct", { percent: format.number(s.collectedPercent) })
                : t("stats.noOrders"),
          },
          {
            label: t("stats.totalDue"),
            value: format.money(s.totalDue),
            note: t("stats.dealersWithDue", { count: format.number(s.dealersWithDueCount) }),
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
        label={navT("dealers")}
        query={dealers}
        onPage={(page) => change({ page: String(page) })}
        filtered={filters.some((name) => params.has(name))}
        onClear={() => change(Object.fromEntries(filters.map((name) => [name, ""])))}
        filters={
          <FilterBar
            search={params.get("search") ?? ""}
            searchHint={t("searchHint")}
            onSearch={(search) => change({ search })}
          >
            <SelectField
              label={t("division")}
              value={params.get("division") ?? ""}
              onChange={(event) => change({ division: event.target.value, district: "" })}
              options={[
                { value: "", label: listT("all") },
                ...places.map((place) => ({ value: place.code, label: place[locale] })),
              ]}
            />
            <SelectField
              label={t("district")}
              value={params.get("district") ?? ""}
              disabled={!division}
              onChange={(event) => change({ district: event.target.value })}
              options={[
                { value: "", label: listT("all") },
                ...(division?.districts ?? []).map((place) => ({
                  value: place.code,
                  label: place[locale],
                })),
              ]}
            />
            <StatusSortFilters
              params={params}
              change={change}
              sorts={[
                { value: "name:asc", label: usersT("sort.name:asc") },
                { value: "name:desc", label: usersT("sort.name:desc") },
                { value: "code:asc", label: t("code") },
                { value: "createdAt:desc", label: usersT("sort.createdAt:desc") },
              ]}
            />
          </FilterBar>
        }
      >
        {(rows) => (
          <DataTable
            caption={navT("dealers")}
            columns={columns}
            rows={rows}
            rowKey={(row) => row.id}
          />
        )}
      </ListPanel>

      {viewing && (
        <DealerViewModal
          dealer={viewing}
          places={places}
          editable={editable}
          onClose={() => setViewing(null)}
          onEdit={(dealer) => {
            setViewing(null);
            setEditing(dealer);
          }}
        />
      )}

      {editing && <DealerEditModal dealer={editing} onClose={() => setEditing(null)} />}

      {deleting && (
        <DeleteRecordModal
          name={deleting.name}
          remove={remove}
          onClose={closeDelete}
          onConfirm={() => remove.mutate(deleting.id, { onSuccess: closeDelete })}
        />
      )}
    </>
  );
}

function DealerViewModal({
  dealer,
  places,
  editable,
  onClose,
  onEdit,
}: {
  dealer: Dealer;
  places: Division[];
  editable: boolean;
  onClose: () => void;
  onEdit: (dealer: Dealer) => void;
}) {
  const t = useTranslations("Dealers");
  const openingT = useTranslations("Opening");
  const creditT = useTranslations("CreditModes");
  const commonT = useTranslations("Common");
  const duesT = useTranslations("Dues");
  const locale = useLocale();
  const format = useFormatters();
  const errorText = useApiErrorText();
  const balanceText = useBalanceText("dealers");
  const { permissions } = useSession();
  const query = dealersApi.useOne(dealer.id);
  const detail = query.data;
  const data = detail ?? dealer;
  const balance = balanceText(data.balance);
  const opening = detail?.opening && balanceText(detail.opening.amount);
  const divisionObj = places.find(({ code }) => code === data.division);
  const districtObj = divisionObj?.districts.find(({ code }) => code === data.district);
  const creditValue =
    data.creditMode === "LIMITED" ? format.money(data.creditLimit) : creditT(data.creditMode);

  const facts: [label: string, value: string | null | undefined | false][] = [
    [t("contactPerson"), data.contactPerson],
    [t("mobile"), data.mobile],
    [t("email"), data.email],
    [t("division"), divisionObj?.[locale]],
    [t("district"), districtObj?.[locale]],
    [t("area"), data.area],
    [t("territory"), data.territory?.name],
    [t("salesExecutive"), data.salesExecutive?.name],
    [t("priceList"), data.priceList?.name],
    [t("creditDays"), data.creditMode !== "CASH_ONLY" && data.creditDays > 0 && format.number(data.creditDays)],
    [t("bin"), data.bin],
    [t("tin"), data.tin],
    [t("billingAddress"), data.billingAddress],
    [t("deliveryAddress"), data.deliveryAddress],
  ];

  return (
    <Modal title={data.name} onClose={onClose}>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
          <ActiveBadge active={data.isActive} />
          <span>{data.code}</span>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <div className="min-w-0 rounded-lg border border-border bg-background p-3">
            <p className="text-xs text-muted">{t("totalAmount")}</p>
            <p className="numeric mt-0.5 text-sm font-semibold wrap-anywhere">
              {format.money(data.totalAmount)}
            </p>
          </div>
          <div className="min-w-0 rounded-lg border border-border bg-background p-3">
            <p className="text-xs text-muted">{t("paidAmount")}</p>
            <p className="numeric mt-0.5 text-sm font-semibold text-success wrap-anywhere">
              {format.money(data.paidAmount)}
            </p>
          </div>
          <div className="min-w-0 rounded-lg border border-border bg-background p-3">
            <p className="text-xs text-muted">{t("dueAmount")}</p>
            <p
              className={`numeric mt-0.5 text-sm font-semibold wrap-anywhere ${
                Number(data.dueAmount) > 0 ? "text-danger" : ""
              }`}
            >
              {format.money(data.dueAmount)}
            </p>
          </div>
          <div className="min-w-0 rounded-lg border border-border bg-background p-3">
            <p className="text-xs text-muted">{balance.label}</p>
            <p className="numeric mt-0.5 text-sm font-semibold wrap-anywhere">{balance.amount}</p>
          </div>
          <div className="min-w-0 rounded-lg border border-border bg-background p-3">
            <p className="text-xs text-muted">{t("orders")}</p>
            <p className="numeric mt-0.5 text-sm font-semibold wrap-anywhere">
              {format.number(data.orderCount)}
            </p>
          </div>
          <div className="min-w-0 rounded-lg border border-border bg-background p-3">
            <p className="text-xs text-muted">{t("credit")}</p>
            <p className="numeric mt-0.5 text-sm font-semibold wrap-anywhere">{creditValue}</p>
          </div>
        </div>

        {opening && (
          <p className="text-sm text-muted">
            {openingT("title")}: <span className="font-medium text-text">{opening.amount}</span> ({opening.label},{" "}
            {format.date(detail!.opening!.date)})
          </p>
        )}

        <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm min-[22.5rem]:grid-cols-2">
          {facts
            .filter(([, value]) => Boolean(value))
            .map(([label, value]) => (
              <div key={label} className="min-w-0">
                <dt className="text-muted">{label}</dt>
                <dd className="mt-0.5 font-medium wrap-anywhere">{value}</dd>
              </div>
            ))}
        </dl>

        {query.error && <Alert>{errorText(query.error)}</Alert>}

        <FormActions>
          <Button variant="secondary" onClick={onClose}>
            {commonT("close")}
          </Button>
          <ButtonLink variant="secondary" href={`/dealers/${data.id}`}>
            {commonT("open")}
          </ButtonLink>
          {permissions.includes("payments.view") && (
            <ButtonLink variant="secondary" href={`/payments/dues/${data.id}`}>
              {duesT("account")}
            </ButtonLink>
          )}
          {editable && <Button onClick={() => onEdit(data)}>{commonT("edit")}</Button>}
        </FormActions>
      </div>
    </Modal>
  );
}

function DealerEditModal({ dealer, onClose }: { dealer: Dealer; onClose: () => void }) {
  const titleId = useId();
  const query = dealersApi.useOne(dealer.id);
  const places = usePlaces();
  const dialog = useMemo(() => ({ titleId, close: onClose }), [titleId, onClose]);

  return (
    <Modal title={dealer.name} size="xl" onClose={onClose}>
      <FormDialogContext value={dialog}>
        <QueryState query={query}>
          {(detail) => (
            <QueryState query={places}>
              {(list) => <DealerForm key={detail.id} dealer={detail} places={list} />}
            </QueryState>
          )}
        </QueryState>
      </FormDialogContext>
    </Modal>
  );
}

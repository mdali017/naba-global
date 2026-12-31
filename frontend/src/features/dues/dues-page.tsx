"use client";

import clsx from "clsx";
import { useTranslations } from "next-intl";
import { type Column, DataTable } from "@/components/shared/data-table";
import { ExportButton } from "@/components/shared/export-button";
import { FilterBar } from "@/components/shared/filter-bar";
import { ListPanel } from "@/components/shared/list-panel";
import { RowActions } from "@/components/shared/row-actions";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { TwoLines } from "@/components/shared/two-lines";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SelectField } from "@/components/ui/select-field";
import { useExecutives } from "@/features/dealers/api";
import { PaymentsTabs } from "@/features/payments/payments-tabs";
import { today } from "@/lib/dates";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import { useListParams } from "@/lib/use-list-params";
import { ages, type DealerDue, useDues, useDuesExportPath } from "./api";

const filterNames = ["search", "state", "salesExecutiveId"];
const views = ["totals", "ages"] as const;
const states = ["due", "overdue", "advance", "followUp"] as const;
const sorts = ["overdue:desc", "due:desc", "name:asc"] as const;

/** What every dealer owes, by age, next to what they paid in advance. */
export function DuesPage() {
  const t = useTranslations("Dues");
  const ageT = useTranslations("Ages");
  const paymentsT = useTranslations("Payments");
  const dealersT = useTranslations("Dealers");
  const listT = useTranslations("List");
  const tableT = useTranslations("Table");
  const navT = useTranslations("Nav");
  const usersT = useTranslations("Users");
  const format = useFormatters();
  const { permissions, assignedOnly } = useSession();
  const [params, change] = useListParams();
  const dues = useDues(params);
  const offset = dues.data ? (dues.data.page - 1) * dues.data.pageSize : 0;
  const exportPath = useDuesExportPath(params);
  const { data: executives = [] } = useExecutives();
  const { totals, followUpsDue = 0 } = dues.data ?? {};
  const byAge = params.get("view") === "ages";
  const shown = byAge ? ages : (["due", "overdue", "advance", "pendingCheques"] as const);
  const labelOf = (key: (typeof shown)[number]) =>
    ages.includes(key as (typeof ages)[number])
      ? ageT(key as (typeof ages)[number])
      : t(key as "due");

  const columns: Column<DealerDue>[] = [
    {
      key: "serial",
      header: tableT("serial"),
      nowrap: true,
      cell: (_, index) => format.number(offset + index + 1),
    },
    {
      key: "name",
      header: dealersT("name"),
      cell: (row) => (
        <TwoLines first={row.name} second={[row.code, row.mobile].filter(Boolean).join(" · ")} />
      ),
    },
    ...shown
      .filter((key) => key !== "pendingCheques")
      .map((key): Column<DealerDue> => ({
        key,
        header: labelOf(key),
        align: "end",
        cell: (row) => (Number(row[key]) > 0 ? format.money(row[key]) : "–"),
      })),
  ];
  if (!byAge) {
    columns.push({
      key: "followUp",
      header: t("nextFollowUp"),
      nowrap: true,
      cell: ({ nextFollowUp }) =>
        nextFollowUp ? (
          nextFollowUp <= today() ? (
            <Badge tone="warning">{format.date(nextFollowUp)}</Badge>
          ) : (
            format.date(nextFollowUp)
          )
        ) : (
          "–"
        ),
    });
  }
  columns.push({
    key: "actions",
    header: usersT("actions"),
    align: "end",
    cell: (row) => <RowActions name={row.name} viewHref={`/payments/dues/${row.id}`} />,
  });

  return (
    <>
      <PageHeader
        title={navT("payments")}
        actions={
          permissions.includes("payments.export") && (
            <ExportButton path={exportPath} name="receivables" />
          )
        }
      />
      <PaymentsTabs />
      {followUpsDue > 0 && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-warning-soft p-4 text-sm text-warning">
          <p>{t("followUpsDue", { count: format.number(followUpsDue) })}</p>
          <Button variant="secondary" onClick={() => change({ state: "followUp" })}>
            {t("showThem")}
          </Button>
        </div>
      )}
      {totals && (
        <div
          className={clsx(
            "mb-4 grid grid-cols-2 gap-4",
            byAge ? "md:grid-cols-3 2xl:grid-cols-5" : "lg:grid-cols-4",
          )}
        >
          {shown.map((key) => (
            <StatCard key={key} label={labelOf(key)} value={format.money(totals[key])} />
          ))}
        </div>
      )}
      <ListPanel
        label={paymentsT("duesTab")}
        query={dues}
        onPage={(page) => change({ page: String(page) })}
        filtered={filterNames.some((name) => params.has(name))}
        onClear={() => change(Object.fromEntries(filterNames.map((name) => [name, ""])))}
        filters={
          <FilterBar
            search={params.get("search") ?? ""}
            searchHint={dealersT("searchHint")}
            onSearch={(search) => change({ search })}
          >
            <SelectField
              label={t("show")}
              value={params.get("state") ?? ""}
              onChange={(event) => change({ state: event.target.value })}
              options={[
                { value: "", label: listT("all") },
                ...states.map((state) => ({ value: state, label: t(`states.${state}`) })),
              ]}
            />
            {!assignedOnly && (
              <SelectField
                label={dealersT("salesExecutive")}
                value={params.get("salesExecutiveId") ?? ""}
                onChange={(event) => change({ salesExecutiveId: event.target.value })}
                options={[
                  { value: "", label: listT("all") },
                  ...executives.map(({ id, name }) => ({ value: id, label: name })),
                ]}
              />
            )}
            <SelectField
              label={t("view")}
              value={byAge ? "ages" : "totals"}
              onChange={(event) =>
                change({ view: event.target.value === "ages" ? "ages" : "" })
              }
              options={views.map((view) => ({ value: view, label: t(`views.${view}`) }))}
            />
            <SelectField
              label={listT("sortBy")}
              value={`${params.get("sort") ?? "overdue"}:${params.get("order") ?? "desc"}`}
              onChange={(event) => {
                const [sort = "", order = ""] = event.target.value.split(":");
                change({ sort, order });
              }}
              options={sorts.map((sort) => ({ value: sort, label: t(`sort.${sort}`) }))}
            />
          </FilterBar>
        }
      >
        {(rows) => (
          <DataTable
            caption={paymentsT("duesTab")}
            columns={columns}
            rows={rows}
            rowKey={(row) => row.id}
          />
        )}
      </ListPanel>
    </>
  );
}

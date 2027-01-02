"use client";

import clsx from "clsx";
import { useTranslations } from "next-intl";
import { useEffect, useRef } from "react";
import { type Column, DataTable } from "@/components/shared/data-table";
import { ListPanel } from "@/components/shared/list-panel";
import { TextLink } from "@/components/shared/text-link";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { SelectField } from "@/components/ui/select-field";
import { TextField } from "@/components/ui/text-field";
import { type ReportColumn, type ReportRow, useReport } from "@/features/reports/api";
import { documentLinks } from "@/lib/document-links";
import { type AmountText } from "@/lib/formatters";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import type { LedgerCheckRow } from "./api";

const numericKinds = ["count", "money", "quantity", "cost", "percent"];

/** Reusable server-paginated breakdown table matching PDF & Excel export rows identically. */
export function ReportBreakdown({
  title,
  reportKey,
  byOptions,
  activeBy,
  search,
  sortParam,
  orderParam,
  page,
  filterQuery,
  onChange,
  onClearSearch,
}: {
  title: string;
  reportKey: string;
  byOptions: { value: string; label: string }[];
  activeBy: string;
  search: string;
  sortParam: string | null;
  orderParam: string | null;
  page: string | null;
  filterQuery: string;
  onChange: (updates: Record<string, string>) => void;
  onClearSearch: () => void;
}) {
  const reportsT = useTranslations("Reports");
  const format = useFormatters();
  const { permissions } = useSession();

  const query = new URLSearchParams(filterQuery);
  if (activeBy) query.set("by", activeBy);
  if (search) query.set("search", search);
  if (sortParam) query.set("sort", sortParam);
  if (orderParam) query.set("order", orderParam);
  if (page) query.set("page", page);

  const report = useReport(reportKey, query.toString());
  const { columns = [], totals = {}, sort, searchable } = report.data ?? {};

  const showValue = ({ kind }: ReportColumn, value: string | null | undefined) => {
    if (value === null || value === undefined || value === "") return "–";
    switch (kind) {
      case "money":
      case "cost":
        return format.money(value as AmountText);
      case "quantity":
      case "count":
        return format.number(value as AmountText);
      case "percent":
        return `${format.number(value as AmountText)}%`;
      case "date":
        return format.date(value);
      case "month":
        return format.monthYear(value.slice(0, 7));
      case "time":
        return format.dateTime(value);
      default:
        return value;
    }
  };

  const linkOf = ({ link }: ReportRow) => {
    if (!link) return undefined;
    if (link.type === "report") return `/reports/${link.id}`;
    if (link.type === "journals") {
      return permissions.includes("accounts.view") ? `/accounts/journals?${link.id}` : undefined;
    }
    const target = documentLinks[link.type];
    if (!target || !permissions.includes(target.permission)) return undefined;
    return `${target.path}/${link.id}${target.after ?? ""}`;
  };

  const tableColumns = columns.map((column): Column<ReportRow> => ({
    key: column.key,
    header: column.header,
    align: numericKinds.includes(column.kind) ? "end" : undefined,
    nowrap: column.nowrap || ["date", "month", "time"].includes(column.kind),
    cell: (row) => {
      const text = showValue(column, row.values[column.key]);
      const href = column.link && linkOf(row);
      return href ? <TextLink href={href}>{text}</TextLink> : text;
    },
  }));
  const sums = Object.fromEntries(
    columns
      .filter((column) => column.key in totals)
      .map((column) => [column.key, showValue(column, totals[column.key])]),
  );

  return (
    <section className="space-y-3" aria-label={title}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">{title}</h2>
        {byOptions.length > 0 && (
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={reportsT("by")}>
            {byOptions.map((option) => {
              const selected = activeBy === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onChange({ by: option.value, sort: "", order: "", page: "1" })}
                  className={clsx(
                    "inline-flex min-h-11 items-center rounded-lg border px-3 text-sm font-medium transition-colors lg:min-h-8",
                    selected
                      ? "border-primary bg-primary text-on-primary"
                      : "border-border bg-surface text-text hover:bg-surface-hover",
                  )}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <ListPanel
        label={title}
        query={report}
        onPage={(next) => onChange({ page: String(next) })}
        filtered={Boolean(search)}
        onClear={onClearSearch}
        filters={
          searchable || sort ? (
            <BreakdownControls
              searchable={Boolean(searchable)}
              search={search}
              searchHint={reportsT("searchHint")}
              onSearch={(next) => onChange({ search: next, page: "1" })}
              sort={sort ?? null}
              columns={columns}
              onSort={(key, order) => onChange({ sort: key, order })}
            />
          ) : undefined
        }
      >
        {(rows) => (
          <DataTable
            caption={title}
            columns={tableColumns}
            rows={rows}
            rowKey={(row) => String(row.position)}
            isStrong={(row) => row.strong === true}
            totals={sums}
          />
        )}
      </ListPanel>
    </section>
  );
}

function BreakdownControls({
  searchable,
  search,
  searchHint,
  onSearch,
  sort,
  columns,
  onSort,
}: {
  searchable: boolean;
  search: string;
  searchHint: string;
  onSearch: (text: string) => void;
  sort: { key: string; order: "asc" | "desc" } | null;
  columns: ReportColumn[];
  onSort: (key: string, order: "asc" | "desc") => void;
}) {
  const reportsT = useTranslations("Reports");
  const listT = useTranslations("List");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    const input = inputRef.current;
    if (input && input !== document.activeElement) input.value = search;
  }, [search]);

  function searchNow() {
    clearTimeout(timer.current);
    timer.current = undefined;
    onSearch(inputRef.current?.value.trim() ?? "");
  }

  return (
    <form
      role={searchable ? "search" : undefined}
      onSubmit={(event) => {
        event.preventDefault();
        if (searchable) searchNow();
      }}
      className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
    >
      {searchable && (
        <TextField
          ref={inputRef}
          type="search"
          label={listT("search")}
          placeholder={searchHint}
          defaultValue={search}
          maxLength={100}
          onBlur={() => timer.current && searchNow()}
          onChange={() => {
            clearTimeout(timer.current);
            timer.current = setTimeout(searchNow, 300);
          }}
        />
      )}
      {sort && (
        <>
          <SelectField
            label={listT("sortBy")}
            value={sort.key}
            onChange={(event) => onSort(event.target.value, sort.order)}
            options={columns.map((column) => ({ value: column.key, label: column.header }))}
          />
          <SelectField
            label={reportsT("order")}
            value={sort.order}
            onChange={(event) => onSort(sort.key, event.target.value as "asc" | "desc")}
            options={[
              { value: "asc", label: reportsT("ascending") },
              { value: "desc", label: reportsT("descending") },
            ]}
          />
        </>
      )}
    </form>
  );
}

/** Displays a clean reconciliation table comparing report totals with the General Ledger. */
export function LedgerCheckCard({
  title,
  agrees,
  rows,
  labelFor,
  note,
}: {
  title: string;
  agrees: boolean;
  rows: LedgerCheckRow[];
  labelFor: (key: string) => string;
  note?: string;
}) {
  const t = useTranslations("FinanceReports.ledger");
  const format = useFormatters();
  return (
    <Card
      title={title}
      action={<Badge tone={agrees ? "success" : "danger"}>{t(agrees ? "agrees" : "differs")}</Badge>}
    >
      {note && <p className="mb-3 text-sm text-warning">{note}</p>}
      <dl className="divide-y divide-border text-sm">
        {rows.map((row) => (
          <div key={row.key} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2">
            <dt className="font-medium text-text">{labelFor(row.key)}</dt>
            <dd className="flex flex-wrap items-baseline justify-end gap-x-4 gap-y-0.5 text-xs sm:text-sm">
              <span className="text-muted">
                {t("reportValue")}{" "}
                <span className="numeric font-medium text-text">{format.money(row.report)}</span>
              </span>
              <span className="text-muted">
                {t("booksValue")}{" "}
                <span className="numeric font-medium text-text">{format.money(row.books)}</span>
              </span>
              <span className={row.agrees ? "numeric text-success" : "numeric font-semibold text-danger"}>
                {row.agrees ? format.money(row.difference) : `${t("difference")} ${format.money(row.difference)}`}
              </span>
            </dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

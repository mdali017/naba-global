"use client";

import { useLocale, useTranslations } from "next-intl";
import { type Column, DataTable } from "@/components/shared/data-table";
import { ActionBar } from "@/components/shared/document-actions";
import { ExportButton } from "@/components/shared/export-button";
import { FilterBar, Filters } from "@/components/shared/filter-bar";
import { ListPanel } from "@/components/shared/list-panel";
import { PageHeader } from "@/components/shared/page-header";
import { PrintButton } from "@/components/shared/print-button";
import { QueryState } from "@/components/shared/query-state";
import { TextLink } from "@/components/shared/text-link";
import { SelectField } from "@/components/ui/select-field";
import { TextField } from "@/components/ui/text-field";
import { today } from "@/lib/dates";
import { documentLinks } from "@/lib/document-links";
import type { AmountText } from "@/lib/formatters";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import { pickParams, useListParams } from "@/lib/use-list-params";
import {
  type ReportColumn,
  type ReportRow,
  type ReportSetup,
  useReport,
  useReportSetup,
} from "./api";

const numbers = ["count", "money", "quantity", "cost", "percent"];

/** One page for every report: what it shows and how is described by the API. */
export function ReportPage({ id }: { id: string }) {
  const navT = useTranslations("Nav");
  const setup = useReportSetup(id);
  // Without it there is still a heading while it loads, or when it cannot be opened.
  if (!setup.data) {
    return (
      <>
        <PageHeader title={navT("reports")} />
        <QueryState query={setup}>{() => null}</QueryState>
      </>
    );
  }
  return <OpenReport key={id} setup={setup.data} />;
}

function OpenReport({ setup }: { setup: ReportSetup }) {
  const t = useTranslations("Reports");
  const listT = useTranslations("List");
  const locale = useLocale();
  const showValue = useReportValue();
  const linkOf = useReportLink();
  const [params, change] = useListParams();
  const { key, title, note, by, filters, mayExport } = setup;

  const hasDays = setup.period === "range";
  const to = params.get("to") ?? today();
  const from = params.get("from") ?? `${to.slice(0, 7)}-01`;
  const names = filters.map((filter) => filter.name);
  const chosen = new URLSearchParams(pickParams(params, [...names, "by", "search", "sort", "order"]));
  if (hasDays) {
    chosen.set("from", from);
    chosen.set("to", to);
  }
  const page = params.get("page");
  const report = useReport(key, `${chosen}${page ? `&page=${page}` : ""}`);
  const { columns = [], totals = {}, sort, searchable } = report.data ?? {};
  const cleared = ["search", ...filters.filter(({ required }) => !required).map(({ name }) => name)];

  const tableColumns = columns.map((column): Column<ReportRow> => ({
    key: column.key,
    header: column.header,
    align: numbers.includes(column.kind) ? "end" : undefined,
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

  const controls = (
    <>
      {by.length > 0 && (
        <SelectField
          label={t("by")}
          value={params.get("by") ?? by[0]!.value}
          // Another grouping has other columns to sort by.
          onChange={(event) => change({ by: event.target.value, sort: "", order: "" })}
          options={by}
        />
      )}
      {hasDays && (
        <>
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
        </>
      )}
      {filters.map(({ name, label, required, options }) => (
        <SelectField
          key={name}
          label={label}
          value={params.get(name) ?? (required ? options[0]?.value : "")}
          onChange={(event) => change({ [name]: event.target.value })}
          options={required ? options : [{ value: "", label: listT("all") }, ...options]}
        />
      ))}
      {sort && (
        <>
          <SelectField
            label={listT("sortBy")}
            value={sort.key}
            onChange={(event) => change({ sort: event.target.value, order: sort.order })}
            options={columns.map((column) => ({ value: column.key, label: column.header }))}
          />
          <SelectField
            label={t("order")}
            value={sort.order}
            onChange={(event) => change({ sort: sort.key, order: event.target.value })}
            options={[
              { value: "asc", label: t("ascending") },
              { value: "desc", label: t("descending") },
            ]}
          />
        </>
      )}
    </>
  );

  return (
    <>
      <PageHeader
        title={title}
        meta={
          <span className="text-sm">
            <TextLink href="/reports">{t("all")}</TextLink>
          </span>
        }
        actions={
          mayExport && (
            <ActionBar>
              <ExportButton path={`/reports/${key}/export?${chosen}&language=${locale}`} name={key} />
              <PrintButton
                prints={[{ label: title, path: `/reports/${key}/pdf?${chosen}`, name: key }]}
              />
            </ActionBar>
          )
        }
      />
      {note && <p className="-mt-3 mb-4 max-w-3xl text-sm text-muted">{note}</p>}
      <ListPanel
        label={title}
        query={report}
        onPage={(next) => change({ page: String(next) })}
        filtered={cleared.some((name) => params.has(name))}
        onClear={() => change(Object.fromEntries(cleared.map((name) => [name, ""])))}
        filters={
          searchable ? (
            <FilterBar
              search={params.get("search") ?? ""}
              searchHint={t("searchHint")}
              onSearch={(search) => change({ search })}
            >
              {controls}
            </FilterBar>
          ) : (
            <Filters>{controls}</Filters>
          )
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
    </>
  );
}

/** A value in the language of the reader. Codes are already in words when they arrive. */
function useReportValue() {
  const format = useFormatters();
  return ({ kind }: ReportColumn, value: string | null | undefined) => {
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
}

/** Where the document or report behind a row is, for those who may open it. */
function useReportLink() {
  const { permissions } = useSession();
  return ({ link }: ReportRow) => {
    if (!link) return undefined;
    if (link.type === "report") return `/reports/${link.id}`;
    if (link.type === "journals") {
      return permissions.includes("accounts.view") ? `/accounts/journals?${link.id}` : undefined;
    }
    const target = documentLinks[link.type];
    if (!target || !permissions.includes(target.permission)) return undefined;
    return `${target.path}/${link.id}${target.after ?? ""}`;
  };
}

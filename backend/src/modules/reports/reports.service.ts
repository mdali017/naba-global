import { Prisma } from "../../generated/prisma/client.js";
import { AppError } from "../../lib/errors.js";
import { costText, moneyText, quantityText, sum } from "../../lib/money.js";
import { pageMeta, toSkipTake } from "../../lib/pagination.js";
import { prisma } from "../../lib/prisma.js";
import type { Language } from "../../services/spreadsheet.service.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { groupNames, reports } from "./definitions/index.js";
import { filters } from "./filters.js";
import type {
  ColumnKind,
  Report,
  ReportColumn,
  ReportGroup,
  ReportRow,
  SqlReport,
} from "./report.types.js";
import { type FilterName, type ReportQuery, reportSchema } from "./reports.schema.js";

const { sql, raw } = Prisma;

const mayOpen = ({ permissions }: AuthContext, report: Report) =>
  report.needs.every((permission) => permissions.includes(permission)) &&
  (!report.anyNeeds || report.anyNeeds.some((permission) => permissions.includes(permission)));
const mayExport = ({ permissions }: AuthContext, { exportNeeds }: Report) =>
  permissions.includes("reports.export") && (!exportNeeds || permissions.includes(exportNeeds));

export function findReport(auth: AuthContext, key: string, use: "view" | "export" = "view") {
  const report = reports.find((entry) => entry.key === key);
  if (!report) throw new AppError(404, "NOT_FOUND", "Report not found");
  if (!mayOpen(auth, report) || (use === "export" && !mayExport(auth, report))) {
    throw new AppError(403, "FORBIDDEN", "Needs the permissions of this report");
  }
  return report;
}

/** The reports this user may open, in their groups. */
export function listReports(auth: AuthContext, language: Language) {
  const open = reports.filter((report) => mayOpen(auth, report));
  return (Object.keys(groupNames) as ReportGroup[])
    .map((group) => ({
      key: group,
      title: groupNames[group][language],
      reports: open
        .filter((report) => report.group === group)
        .map(({ key, title }) => ({ key, title: title[language] })),
    }))
    .filter((group) => group.reports.length > 0);
}

/** A user who sees only their own dealers has no use for other people's names. */
const filtersOf = (auth: AuthContext, report: Report): FilterName[] =>
  (report.filters ?? []).filter((name) => name !== "salesExecutiveId" || !auth.assignedOnly);

/** What the page of a report needs before it can ask for rows. */
export async function describeReport(auth: AuthContext, report: Report, language: Language) {
  const choices = [];
  for (const name of filtersOf(auth, report)) {
    const { label, required = false, options } = filters[name];
    choices.push({ name, label: label[language], required, options: await options(auth, language) });
  }
  return {
    key: report.key,
    title: report.title[language],
    note: report.note?.[language] ?? null,
    period: report.period,
    by: (report.by ?? []).map(({ key, label }) => ({ value: key, label: label[language] })),
    filters: choices,
    mayExport: mayExport(auth, report),
  };
}

/** The filters that were chosen, in words, for the top of a printed or exported report. */
export async function chosenFilters(
  auth: AuthContext,
  report: Report,
  query: ReportQuery,
  language: Language,
) {
  const chosen: { label: string; value: string }[] = [];
  const by = report.by?.find(({ key }) => key === query.by) ?? report.by?.[0];
  if (by) {
    chosen.push({ label: language === "bn" ? "কী অনুযায়ী" : "Grouped by", value: by.label[language] });
  }
  for (const name of filtersOf(auth, report)) {
    const { label, required, options } = filters[name];
    if (!query[name] && !required) continue;
    const all = await options(auth, language);
    const option = query[name] ? all.find(({ value }) => value === query[name]) : all[0];
    if (option) chosen.push({ label: label[language], value: option.label });
  }
  if (query.search) {
    chosen.push({ label: language === "bn" ? "খোঁজ" : "Search", value: query.search });
  }
  return chosen;
}

/** Columns without permission are never asked for, so they cannot reach anyone by mistake. */
export function columnsOf(auth: AuthContext, report: Report, query: ReportQuery) {
  const columns = typeof report.columns === "function" ? report.columns(query) : report.columns;
  return columns.filter(({ needs }) => !needs || auth.permissions.includes(needs));
}

const texts: Partial<Record<ColumnKind, (value: string) => string>> = {
  money: moneyText,
  quantity: quantityText,
  cost: costText,
};
const clean = (column: ReportColumn, value: string | null | undefined) =>
  value === null || value === undefined ? null : (texts[column.kind ?? "text"]?.(value) ?? value);

/** Text for LIKE, where % and _ in what the user typed mean themselves. */
const contains = (value: string) => `%${value.replace(/[\\%_]/g, "\\$&")}%`;

const isSearched = ({ kind = "text" }: ReportColumn) => kind === "text";

/** Finds a column by what the reader sees, so also by the words for a code, in either language. */
function matches({ key, labels }: ReportColumn, search: string) {
  const value = sql`${name(key)}::text`;
  const byText = sql`${value} ILIKE ${contains(search)}`;
  if (!labels) return byText;
  const wanted = search.toLowerCase();
  const codes = Object.keys(labels);
  const found = codes.filter((code) =>
    Object.values(labels[code]!).some((word) => word.toLowerCase().includes(wanted)),
  );
  return sql`(${value} = ANY(${found}) OR (${byText} AND ${value} <> ALL(${codes})))`;
}

type Raw = Record<string, string | null>;
type Page = { skip: number; take: number };

// The keys come from the definitions, never from the request.
const name = (key: string) => raw(`r."${key}"`);

/** Everything about a report that has to be known before the database is asked. */
function prepare(auth: AuthContext, report: SqlReport, query: ReportQuery) {
  const columns = columnsOf(auth, report, query);
  const searched = columns.filter(isSearched);
  const usual = report.sort(query);
  const chosen = columns.find(({ key }) => key === query.sort);
  const sort = {
    key: chosen?.key ?? usual.key,
    order: query.order ?? (chosen ? "asc" : usual.order),
  };
  const by = ({ key, order }: typeof sort) =>
    sql`${name(key)} ${raw(order === "asc" ? "ASC" : "DESC")} NULLS LAST`;
  return {
    columns,
    source: sql`WITH report AS (${report.sql(auth, query)})`,
    where:
      query.search && searched.length > 0
        ? sql`WHERE ${Prisma.join(
            searched.map((column) => matches(column, query.search!)),
            " OR ",
          )}`
        : Prisma.empty,
    sort,
    order: sql`ORDER BY ${by(sort)}, ${by(usual)}, r::text`,
  };
}
type Prepared = ReturnType<typeof prepare>;

async function findRows({ columns, source, where, order }: Prepared, { skip, take }: Page) {
  const rows = await prisma.$queryRaw<(Raw & { link_type: string | null; link_id: string | null })[]>`
    ${source}
    SELECT ${Prisma.join(columns.map(({ key }) => sql`${name(key)}::text AS ${raw(`"${key}"`)}`))},
      r.link_type::text AS link_type, r.link_id::text AS link_id
    FROM report r ${where} ${order} LIMIT ${take} OFFSET ${skip}`;
  return rows.map(({ link_type: type, link_id: id, ...values }): ReportRow => ({
    values: Object.fromEntries(
      columns.map((column) => [column.key, clean(column, values[column.key])]),
    ),
    ...(type && id && { link: { type, id } }),
  }));
}

/** How many rows there are, and the sums below them. */
async function findSums({ columns, source, where }: Prepared) {
  const summed = columns.filter((column) => column.total);
  const [sums] = await prisma.$queryRaw<Raw[]>`
    ${source}
    SELECT ${Prisma.join([
      sql`count(*)::text AS "row count"`,
      ...summed.map(({ key }) => sql`coalesce(sum(${name(key)}), 0)::text AS ${raw(`"${key}"`)}`),
    ])}
    FROM report r ${where}`;
  return {
    total: Number(sums!["row count"]),
    totals: Object.fromEntries(
      summed.map((column) => [column.key, clean(column, sums![column.key])]),
    ) as Raw,
  };
}

/**
 * Rows, sums and the number of rows of a report. The screen, PDF, Excel and the dashboard all
 * come from here, so they can never disagree.
 */
export async function runReport(
  auth: AuthContext,
  report: Report,
  query: ReportQuery,
  page: Page = toSkipTake(query),
) {
  if ("sql" in report) {
    const prepared = prepare(auth, report, query);
    const [rows, sums] = await Promise.all([findRows(prepared, page), findSums(prepared)]);
    return { columns: prepared.columns, sort: prepared.sort, rows, ...sums };
  }

  const columns = columnsOf(auth, report, query);
  const searched = columns.filter(isSearched);
  const all = await report.rows(auth, query);
  const wanted = query.search?.toLowerCase();
  const rows = wanted
    ? all.filter(({ values }) =>
        searched.some((column) =>
          inWords(column, values[column.key] ?? null, query.language)?.toLowerCase().includes(wanted),
        ),
      )
    : all;
  return {
    columns,
    sort: null,
    rows: rows.slice(page.skip, page.skip + page.take).map((row): ReportRow => ({
      ...row,
      values: Object.fromEntries(
        columns.map((column) => [column.key, clean(column, row.values[column.key])]),
      ),
    })),
    total: rows.length,
    totals: Object.fromEntries(
      columns
        .filter((column) => column.total)
        .map(({ key }) => [key, moneyText(sum(rows.map((row) => row.values[key] ?? 0)))]),
    ) as Raw,
  };
}

type Days = { from: string; to: string };

/** A report for the dashboard. Nothing for users who may not open that report themselves. */
function forDashboard(auth: AuthContext, key: string, days: Days) {
  const report = reports.find((entry): entry is SqlReport => entry.key === key && "sql" in entry);
  if (!report) throw new Error(`There is no report ${key} for the dashboard`);
  return mayOpen(auth, report)
    ? { report, query: reportSchema.parse({ ...days, by: "month", order: "asc" }) }
    : undefined;
}

/** The sums of a report. */
export async function reportTotals(auth: AuthContext, key: string, days: Days) {
  const wanted = forDashboard(auth, key, days);
  if (!wanted) return undefined;
  const { totals } = await findSums(prepare(auth, wanted.report, wanted.query));
  return totals as Record<string, string>;
}

/** The figures of a report per month, by the first day of the month. */
export async function reportByMonth(auth: AuthContext, key: string, days: Days) {
  const wanted = forDashboard(auth, key, days);
  if (!wanted) return undefined;
  const rows = await findRows(prepare(auth, wanted.report, wanted.query), { skip: 0, take: 100 });
  return new Map(rows.map(({ values }) => [values.month!, values as Record<string, string>]));
}

/** How a report puts its rows together, for sums that the report itself does not have. */
export function reportSource(auth: AuthContext, key: string, days: Days) {
  const wanted = forDashboard(auth, key, days);
  return wanted?.report.sql(auth, wanted.query);
}

/** Codes in words. Everything else is already text. */
export const inWords = (column: ReportColumn, value: string | null, language: Language) =>
  value === null ? null : (column.labels?.[value]?.[language] ?? value);

/** One page of a report for the screen, with its columns in the language of the reader. */
export async function showReport(auth: AuthContext, report: Report, asked: ReportQuery) {
  const onePage = "rows" in report && report.onePage;
  const query = onePage ? { ...asked, page: 1, pageSize: 1000 } : asked;
  const { columns, rows, total, totals, sort } = await runReport(auth, report, query);
  const { language } = query;
  return {
    data: rows.map((row) => ({
      ...row,
      values: Object.fromEntries(
        columns.map((column) => [
          column.key,
          inWords(column, row.values[column.key] ?? null, language),
        ]),
      ),
    })),
    meta: {
      ...pageMeta(query, total),
      columns: columns.map(({ key, header, kind = "text", link = false, nowrap = false }) => ({
        key,
        header: header[language],
        kind,
        link,
        nowrap,
      })),
      totals,
      sort,
      searchable: columns.some(isSearched),
    },
  };
}

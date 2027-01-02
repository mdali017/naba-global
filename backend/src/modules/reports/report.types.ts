import type { Permission } from "../../config/permissions.js";
import type { Prisma } from "../../generated/prisma/client.js";
import type { Language } from "../../services/spreadsheet.service.js";
import type { AuthContext } from "../auth/auth.repository.js";
import type { FilterName, ReportQuery } from "./reports.schema.js";

export type Text = Record<Language, string>;

export type ColumnKind =
  | "text"
  | "date"
  | "month"
  | "time"
  | "count"
  | "money"
  | "quantity"
  | "cost"
  | "percent";

export type ReportColumn = {
  /** Name of the column in the query of the report. */
  key: string;
  header: Text;
  kind?: ColumnKind;
  /** Has a sum below the rows. */
  total?: boolean;
  /** Left out completely for users without it. */
  needs?: Permission;
  /** Codes in words, such as CASH. A value that is not in here is shown as it is. */
  labels?: Record<string, Text>;
  /** The link of the row is on this column. */
  link?: boolean;
  /** A number or code that has to stay on one line. */
  nowrap?: boolean;
  /** Width in Excel. */
  width?: number;
};

export type ReportRow = {
  values: Record<string, string | null>;
  /** What is behind the row: a kind of document with its id, or another report. */
  link?: { type: string; id: string };
  /** A subtotal. */
  strong?: boolean;
};

export type ReportGroup = "sales" | "dealers" | "purchase" | "factory" | "finance" | "people";

type Common = {
  key: string;
  group: ReportGroup;
  title: Text;
  /** What the figures mean, where that is not obvious. */
  note?: Text;
  /** All of these are needed, besides reports.view. */
  needs: Permission[];
  /** At least one of these is needed, besides reports.view and `needs`. */
  anyNeeds?: Permission[];
  /** Needed for PDF and Excel, besides reports.export. */
  exportNeeds?: Permission;
  /** From day to day, or how things are now. */
  period: "range" | "now";
  /** Ways to put the rows together. The first one is the usual one. */
  by?: { key: string; label: Text }[];
  filters?: FilterName[];
  columns: ReportColumn[] | ((query: ReportQuery) => ReportColumn[]);
};

/** `sql` gives one row per line of the report, with the columns by their key, link_type and link_id. */
export type SqlReport = Common & {
  sql: (auth: AuthContext, query: ReportQuery) => Prisma.Sql;
  sort: (query: ReportQuery) => { key: string; order: "asc" | "desc" };
};

/** For statements whose rows have a fixed order. They are short, so they are made in one go. */
export type FixedReport = Common & {
  rows: (auth: AuthContext, query: ReportQuery) => Promise<ReportRow[]>;
  /** A statement that makes no sense in parts. */
  onePage?: boolean;
};

export type Report = SqlReport | FixedReport;

/** Keeps the type of a list of reports without repeating it at every one. */
export const defineReports = (reports: Report[]) => reports;

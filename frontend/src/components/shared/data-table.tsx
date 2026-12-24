import clsx from "clsx";
import type { ReactNode } from "react";

export type Column<Row> = {
  key: string;
  header: string;
  cell: (row: Row) => ReactNode;
  align?: "start" | "end";
  /** Keeps short values such as dates on one line. Columns aligned to the end always are. */
  nowrap?: boolean;
};

type DataTableProps<Row> = {
  caption: string;
  columns: Column<Row>[];
  rows: Row[];
  rowKey: (row: Row) => string;
  /** Not needed inside a ListPanel, which has its own text for an empty list. */
  emptyText?: string;
};

/** Names the box that decides whether there is room. See "as-columns" in globals.css. */
const boxFor = (columns: number) =>
  columns > 6 ? "@container/many" : columns > 4 ? "@container/some" : "@container/few";

/**
 * A table where there is room, stacked label and value rows where there is not.
 * It reacts to its own width, so it also works inside narrow cards on a desktop.
 * Explicit roles keep it a table for screen readers when CSS changes `display`.
 */
export function DataTable<Row>({ caption, columns, rows, rowKey, emptyText }: DataTableProps<Row>) {
  if (rows.length === 0) return <p className="py-8 text-center text-muted">{emptyText}</p>;

  return (
    <div className={boxFor(columns.length)}>
      <table role="table" className="block w-full text-sm as-columns:table">
        <caption className="sr-only">{caption}</caption>
        <thead role="rowgroup" className="sr-only as-columns:not-sr-only as-columns:table-header-group">
          <tr role="row" className="as-columns:border-b as-columns:border-border">
            {columns.map((column) => (
              <th
                key={column.key}
                role="columnheader"
                scope="col"
                className={clsx(
                  "px-3 pb-2 font-medium text-muted first:pl-0 last:pr-0",
                  column.align === "end" ? "text-right" : "text-left",
                )}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup" className="block divide-y divide-border as-columns:table-row-group">
          {rows.map((row) => (
            <tr
              key={rowKey(row)}
              role="row"
              className="block py-3 first:pt-0 last:pb-0 as-columns:table-row"
            >
              {columns.map((column, index) => (
                <td
                  key={column.key}
                  role="cell"
                  className={clsx(
                    "flex items-baseline justify-between gap-4 py-1 as-columns:table-cell as-columns:align-baseline as-columns:px-3 as-columns:py-3 as-columns:first:pl-0 as-columns:last:pr-0",
                    index === 0 && "font-medium",
                    column.align === "end" && "numeric as-columns:text-right",
                  )}
                >
                  <span aria-hidden className="shrink-0 font-sans font-normal text-muted as-columns:hidden">
                    {column.header}
                  </span>
                  <span
                    className={clsx(
                      "min-w-0 text-right wrap-anywhere",
                      column.align !== "end" && "as-columns:text-left",
                      (column.nowrap || column.align === "end") && "as-columns:whitespace-nowrap",
                    )}
                  >
                    {column.cell(row)}
                  </span>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

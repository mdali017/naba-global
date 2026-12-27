"use client";

import type { UseQueryResult } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { SelectField } from "@/components/ui/select-field";
import { TextField } from "@/components/ui/text-field";
import type { Page } from "@/lib/api-client";
import { useFormatters } from "@/lib/use-formatters";
import type { useListParams } from "@/lib/use-list-params";
import { type Column, DataTable } from "./data-table";
import type { DocumentStatus } from "./document-status-badge";
import { FilterBar } from "./filter-bar";
import { ListPanel } from "./list-panel";
import { OpenLink } from "./open-link";

type DocumentListProps<Row> = {
  label: string;
  searchHint: string;
  query: UseQueryResult<Page<Row>>;
  list: ReturnType<typeof useListParams>;
  statuses: readonly DocumentStatus[];
  columns: Column<Row>[];
  hrefOf: (row: Row) => string;
  /** Filters that only this kind of document has, and their names in the address. */
  filters?: ReactNode;
  filterNames?: string[];
};

/** A list of documents with a number, a date and a status. */
export function DocumentList<Row extends { id: string; number: string }>(
  props: DocumentListProps<Row>,
) {
  const { label, searchHint, query, list, statuses, columns, hrefOf, filters } = props;
  const [params, change] = list;
  const t = useTranslations("List");
  const tableT = useTranslations("Table");
  const usersT = useTranslations("Users");
  const statusT = useTranslations("DocumentStatus");
  const format = useFormatters();
  const offset = query.data ? (query.data.page - 1) * query.data.pageSize : 0;
  const names = ["search", "status", "from", "to", ...(props.filterNames ?? [])];

  return (
    <ListPanel
      label={label}
      query={query}
      onPage={(page) => change({ page: String(page) })}
      filtered={names.some((name) => params.has(name))}
      onClear={() => change(Object.fromEntries(names.map((name) => [name, ""])))}
      filters={
        <FilterBar
          search={params.get("search") ?? ""}
          searchHint={searchHint}
          onSearch={(search) => change({ search })}
        >
          <SelectField
            label={usersT("status")}
            value={params.get("status") ?? ""}
            onChange={(event) => change({ status: event.target.value })}
            options={[
              { value: "", label: t("all") },
              ...statuses.map((status) => ({ value: status, label: statusT(status) })),
            ]}
          />
          {filters}
          <TextField
            label={t("from")}
            type="date"
            value={params.get("from") ?? ""}
            max={params.get("to") ?? undefined}
            onChange={(event) => change({ from: event.target.value })}
          />
          <TextField
            label={t("to")}
            type="date"
            value={params.get("to") ?? ""}
            min={params.get("from") ?? undefined}
            onChange={(event) => change({ to: event.target.value })}
          />
          <SelectField
            label={t("sortBy")}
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
          caption={label}
          columns={[
            {
              key: "serial",
              header: tableT("serial"),
              nowrap: true,
              cell: (_, index) => format.number(offset + index + 1),
            },
            ...columns,
            {
              key: "actions",
              header: usersT("actions"),
              align: "end",
              cell: (row) => <OpenLink href={hrefOf(row)} name={row.number} />,
            },
          ]}
          rows={rows}
          rowKey={(row) => row.id}
        />
      )}
    </ListPanel>
  );
}

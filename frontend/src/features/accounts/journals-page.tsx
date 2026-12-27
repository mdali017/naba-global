"use client";

import { useTranslations } from "next-intl";
import { type Column, DataTable } from "@/components/shared/data-table";
import { FilterBar } from "@/components/shared/filter-bar";
import { ListPanel } from "@/components/shared/list-panel";
import { PageHeader } from "@/components/shared/page-header";
import { TwoLines } from "@/components/shared/two-lines";
import { SelectField } from "@/components/ui/select-field";
import { TextField } from "@/components/ui/text-field";
import { useFormatters } from "@/lib/use-formatters";
import { useListParams } from "@/lib/use-list-params";
import { AccountsTabs } from "./accounts-tabs";
import { type Journal, useAccountName, useChart, useJournals } from "./api";
import { SourceLink, useSourceName } from "./source-link";

const filterNames = ["search", "accountId", "from", "to"];

/** Everything that was ever booked, whatever document it came from. */
export function JournalsPage() {
  const t = useTranslations("Accounts");
  const documentT = useTranslations("Documents");
  const inventoryT = useTranslations("Inventory");
  const listT = useTranslations("List");
  const tableT = useTranslations("Table");
  const navT = useTranslations("Nav");
  const format = useFormatters();
  const accountName = useAccountName();
  const sourceName = useSourceName();
  const [params, change] = useListParams();
  const journals = useJournals(params);
  const offset = journals.data ? (journals.data.page - 1) * journals.data.pageSize : 0;
  const { data: chart = [] } = useChart();

  const columns: Column<Journal>[] = [
    {
      key: "serial",
      header: tableT("serial"),
      nowrap: true,
      cell: (_, index) => format.number(offset + index + 1),
    },
    {
      key: "number",
      header: documentT("number"),
      cell: (row) => <TwoLines first={row.number} second={format.date(row.date)} />,
    },
    {
      key: "what",
      header: t("what"),
      cell: (row) => {
        const name = sourceName(row.sourceType);
        return (
          <>
            {row.isReversal ? inventoryT("reversalOf", { kind: name }) : name}{" "}
            <SourceLink {...row} />
            {row.note && <span className="block text-muted">{row.note}</span>}
          </>
        );
      },
    },
    {
      key: "lines",
      header: t("lines"),
      cell: (row) => (
        <span className="block space-y-1">
          {row.lines.map((line) => (
            <span key={line.id} className="block">
              {t(Number(line.debit) > 0 ? "debit" : "credit")}: {accountName(line.account)}{" "}
              <span className="numeric">
                {format.money(Number(line.debit) > 0 ? line.debit : line.credit)}
              </span>
            </span>
          ))}
        </span>
      ),
    },
    { key: "amount", header: t("amount"), align: "end", cell: (row) => format.money(row.amount) },
  ];

  return (
    <>
      <PageHeader title={navT("accounts")} />
      <AccountsTabs />
      <ListPanel
        label={t("journalsTab")}
        query={journals}
        onPage={(page) => change({ page: String(page) })}
        filtered={filterNames.some((name) => params.has(name))}
        onClear={() => change(Object.fromEntries(filterNames.map((name) => [name, ""])))}
        filters={
          <FilterBar
            search={params.get("search") ?? ""}
            searchHint={t("searchHint")}
            onSearch={(search) => change({ search })}
          >
            <SelectField
              label={t("account")}
              value={params.get("accountId") ?? ""}
              onChange={(event) => change({ accountId: event.target.value })}
              options={[
                { value: "", label: listT("all") },
                ...chart.map((row) => ({ value: row.id, label: `${row.code} ${accountName(row)}` })),
              ]}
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
          </FilterBar>
        }
      >
        {(rows) => (
          <DataTable
            caption={t("journalsTab")}
            columns={columns}
            rows={rows}
            rowKey={(row) => row.id}
          />
        )}
      </ListPanel>
    </>
  );
}

"use client";

import { useTranslations } from "next-intl";
import { type Column, DataTable } from "@/components/shared/data-table";
import { Filters } from "@/components/shared/filter-bar";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { StatCard } from "@/components/shared/stat-card";
import { TwoLines } from "@/components/shared/two-lines";
import { Alert } from "@/components/ui/alert";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { SelectField } from "@/components/ui/select-field";
import { TextField } from "@/components/ui/text-field";
import { type MoneyAccount, useMoneyAccounts } from "@/features/money-accounts/api";
import { today } from "@/lib/dates";
import { useSession } from "@/lib/session-context";
import { useApiErrorText } from "@/lib/use-api-error-text";
import { useFormatters } from "@/lib/use-formatters";
import { useListParams } from "@/lib/use-list-params";
import { AccountsTabs } from "./accounts-tabs";
import { type BookRow, useBook, useMatch } from "./api";
import { SourceLink, useSourceName } from "./source-link";

export function BookPage() {
  const navT = useTranslations("Nav");
  const accounts = useMoneyAccounts();
  return (
    <>
      <PageHeader title={navT("accounts")} />
      <AccountsTabs />
      <QueryState query={accounts}>{(data) => <Book accounts={data} />}</QueryState>
    </>
  );
}

/** What came into and went out of one cash box or bank, and what the bank has seen of it. */
function Book({ accounts }: { accounts: MoneyAccount[] }) {
  const t = useTranslations("Accounts");
  const documentT = useTranslations("Documents");
  const listT = useTranslations("List");
  const inventoryT = useTranslations("Inventory");
  const errorText = useApiErrorText();
  const format = useFormatters();
  const sourceName = useSourceName();
  const mayMatch = useSession().permissions.includes("accounts.post");
  const [params, change] = useListParams();
  const accountId = params.get("account") ?? accounts[0]?.id ?? "";
  const to = params.get("to") ?? today();
  const from = params.get("from") ?? `${to.slice(0, 7)}-01`;
  const book = useBook(accountId, from, to);
  const match = useMatch();
  const isBank = accounts.find((row) => row.id === accountId)?.kind !== "CASH";
  const shown = (amount: `${number}`) => (Number(amount) > 0 ? format.money(amount) : "–");

  const columns: Column<BookRow>[] = [
    { key: "date", header: documentT("date"), nowrap: true, cell: (row) => format.date(row.date) },
    {
      key: "what",
      header: t("what"),
      cell: (row) => {
        const name = sourceName(row.sourceType);
        return (
          <TwoLines
            first={row.isReversal ? inventoryT("reversalOf", { kind: name }) : name}
            second={row.note}
          />
        );
      },
    },
    { key: "number", header: documentT("number"), cell: (row) => <SourceLink {...row} /> },
    { key: "in", header: t("moneyIn"), align: "end", cell: (row) => shown(row.debit) },
    { key: "out", header: t("moneyOut"), align: "end", cell: (row) => shown(row.credit) },
    { key: "balance", header: t("balance"), align: "end", cell: (row) => format.money(row.balance) },
  ];
  if (isBank) {
    columns.push({
      key: "matched",
      header: t("onStatement"),
      cell: (row) => (
        <Checkbox
          label={t("seen")}
          checked={row.matched}
          disabled={!mayMatch}
          onChange={(event) => match.mutate({ id: row.id, matched: event.target.checked })}
        />
      ),
    });
  }

  return (
    <div className="space-y-4">
      <Card title={t("bookTab")}>
        <Filters className="">
          <SelectField
            label={t("account")}
            value={accountId}
            onChange={(event) => change({ account: event.target.value })}
            options={accounts.map(({ id, name }) => ({ value: id, label: name }))}
          />
          <TextField
            label={listT("from")}
            type="date"
            value={from}
            max={to}
            onChange={(event) => event.target.value && change({ from: event.target.value })}
          />
          <TextField
            label={listT("to")}
            type="date"
            value={to}
            min={from}
            max={today()}
            onChange={(event) => event.target.value && change({ to: event.target.value })}
          />
        </Filters>
      </Card>
      <QueryState query={book}>
        {(data) => (
          <>
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <StatCard label={t("opening")} value={format.money(data.opening)} />
              <StatCard label={t("moneyIn")} value={format.money(data.moneyIn)} />
              <StatCard label={t("moneyOut")} value={format.money(data.moneyOut)} />
              <StatCard label={t("closing")} value={format.money(data.closing)} />
            </div>
            {isBank && (
              <Card title={t("statementTitle")}>
                <p className="max-w-2xl text-sm text-muted">{t("statementText")}</p>
                <p className="mt-2 text-lg font-semibold">{format.money(data.onStatement)}</p>
              </Card>
            )}
            {match.isError && <Alert>{errorText(match.error)}</Alert>}
            <Card title={data.account.name}>
              <DataTable
                caption={data.account.name}
                emptyText={t("nothingInPeriod")}
                columns={columns}
                rows={data.rows}
                rowKey={(row) => row.id}
              />
            </Card>
          </>
        )}
      </QueryState>
    </div>
  );
}

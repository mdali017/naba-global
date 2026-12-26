"use client";

import { useLocale, useTranslations } from "next-intl";
import { type Column, DataTable } from "@/components/shared/data-table";
import { ActionBar } from "@/components/shared/document-actions";
import { ExportButton } from "@/components/shared/export-button";
import { Filters } from "@/components/shared/filter-bar";
import { PageHeader } from "@/components/shared/page-header";
import { PrintButton } from "@/components/shared/print-button";
import { QueryState } from "@/components/shared/query-state";
import { StatCard } from "@/components/shared/stat-card";
import { TextLink } from "@/components/shared/text-link";
import { TwoLines } from "@/components/shared/two-lines";
import { Card } from "@/components/ui/card";
import { TextField } from "@/components/ui/text-field";
import { useBalanceText } from "@/components/shared/balance";
import { addDays, today } from "@/lib/dates";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import { useListParams } from "@/lib/use-list-params";
import { type StatementRow, useStatement } from "./api";

const sources: Record<string, { path: string; permission: string }> = {
  invoice: { path: "/invoices", permission: "invoices.view" },
  creditNote: { path: "/returns", permission: "returns.view" },
  receipt: { path: "/payments", permission: "payments.view" },
  dealerRefund: { path: "/payments/refunds", permission: "payments.view" },
  commission: { path: "/pricing-rules/commissions", permission: "pricingRules.view" },
};

/** A dealer's account from day to day, to look at, print or export. */
export function StatementPage({ id }: { id: string }) {
  const t = useTranslations("Dues");
  const typeT = useTranslations("StatementTypes");
  const documentT = useTranslations("Documents");
  const inventoryT = useTranslations("Inventory");
  const listT = useTranslations("List");
  const locale = useLocale();
  const format = useFormatters();
  const balanceText = useBalanceText("dealers");
  const { permissions } = useSession();
  const [params, change] = useListParams();
  const to = params.get("to") ?? today();
  const from = params.get("from") ?? addDays(to, -90);
  const range = new URLSearchParams({ from, to }).toString();
  const statement = useStatement(id, range);
  const path = `/receivables/${id}/statement`;
  const { dealer } = statement.data ?? {};

  const columns: Column<StatementRow>[] = [
    { key: "date", header: documentT("date"), nowrap: true, cell: (row) => format.date(row.date) },
    {
      key: "what",
      header: t("what"),
      cell: (row) => {
        const type = typeT.has(row.type as "invoice") ? typeT(row.type as "invoice") : row.type;
        return (
          <TwoLines
            first={row.isReversal ? inventoryT("reversalOf", { kind: type }) : type}
            second={row.note}
          />
        );
      },
    },
    {
      key: "number",
      header: documentT("number"),
      cell: ({ type, sourceId, number }) => {
        const source = sources[type];
        return source && number && permissions.includes(source.permission) ? (
          <TextLink href={`${source.path}/${sourceId}`}>{number}</TextLink>
        ) : (
          (number ?? "–")
        );
      },
    },
    {
      key: "debit",
      header: t("added"),
      align: "end",
      cell: (row) => (Number(row.debit) > 0 ? format.money(row.debit) : "–"),
    },
    {
      key: "credit",
      header: t("paid"),
      align: "end",
      cell: (row) => (Number(row.credit) > 0 ? format.money(row.credit) : "–"),
    },
    {
      key: "balance",
      header: t("balance"),
      align: "end",
      cell: (row) => format.money(row.balance),
    },
  ];

  return (
    <>
      <PageHeader
        title={dealer ? t("statementOf", { name: dealer.name }) : t("statement")}
        actions={
          dealer && (
            <ActionBar>
              {permissions.includes("payments.export") && (
                <ExportButton
                  path={`${path}/export?${range}&language=${locale}`}
                  name={`statement-${dealer.code}`}
                />
              )}
              <PrintButton
                prints={[
                  {
                    label: t("statement"),
                    path: `${path}/pdf?${range}`,
                    name: `Statement-${dealer.code}`,
                  },
                ]}
              />
            </ActionBar>
          )
        }
      />
      <div className="space-y-4">
        <Card title={t("period")}>
          <Filters className="">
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
              onChange={(event) => event.target.value && change({ to: event.target.value })}
            />
          </Filters>
        </Card>
        <QueryState query={statement}>
          {(data) => {
            const [opening, closing] = [balanceText(data.opening), balanceText(data.closing)];
            return (
              <>
                <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                  <StatCard label={t("before")} value={opening.amount} note={opening.label} />
                  <StatCard label={t("added")} value={format.money(data.debit)} />
                  <StatCard label={t("paid")} value={format.money(data.credit)} />
                  <StatCard label={t("after")} value={closing.amount} note={closing.label} />
                </div>
                <Card title={t("statement")}>
                  <DataTable
                    caption={t("statement")}
                    emptyText={t("noEntries")}
                    columns={columns}
                    rows={data.rows}
                    rowKey={(row) => row.id}
                  />
                </Card>
              </>
            );
          }}
        </QueryState>
      </div>
    </>
  );
}

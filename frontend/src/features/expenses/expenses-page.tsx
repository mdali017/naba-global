"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Decimal from "decimal.js";
import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { type Column, DataTable } from "@/components/shared/data-table";
import { ActionBar } from "@/components/shared/document-actions";
import { FilterBar } from "@/components/shared/filter-bar";
import { ListPanel } from "@/components/shared/list-panel";
import { OpenLink } from "@/components/shared/open-link";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { TwoLines } from "@/components/shared/two-lines";
import { Alert } from "@/components/ui/alert";
import { AmountField } from "@/components/ui/amount-field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FormActions, Modal } from "@/components/ui/modal";
import { SelectField } from "@/components/ui/select-field";
import { TextAreaField } from "@/components/ui/text-area-field";
import { TextField } from "@/components/ui/text-field";
import { type Entry, entriesApi, useAccountName } from "@/features/accounts/api";
import { useFinanceNetProfitSummary } from "@/features/finance-reports/api";
import { PeriodPresets } from "@/features/finance-reports/period-presets";
import { useMoneyAccounts } from "@/features/money-accounts/api";
import { api } from "@/lib/api-client";
import { today } from "@/lib/dates";
import { toAmount } from "@/lib/form";
import { useNewId } from "@/lib/new-id";
import { useSession } from "@/lib/session-context";
import { useApiErrorText } from "@/lib/use-api-error-text";
import { useFormatters } from "@/lib/use-formatters";
import { useListParams } from "@/lib/use-list-params";

export type ExpenseCategory = {
  id: string;
  code: string;
  name: string;
  systemKey: string | null;
};

const defaultCategoryKeyMap: Record<string, string> = {
  "Office rent": "officeRent",
  "Office party": "officeParty",
  "Utilities & electricity": "utilities",
  "Internet & mobile": "internet",
  "Snacks & refreshments": "snacks",
  "Conveyance & travel": "travel",
  "Marketing & promotion": "marketing",
};

export function useExpenseLabel() {
  const t = useTranslations("Expenses.defaultCategories");
  const accountName = useAccountName();
  return (account: { name: string; systemKey: string | null }) => {
    if (account.systemKey) return accountName(account);
    const key = defaultCategoryKeyMap[account.name];
    return key ? t(key as "officeRent") : account.name;
  };
}

function useExpenseCategories() {
  return useQuery({
    queryKey: ["accounts", "expenses", "categories"],
    queryFn: () => api<ExpenseCategory[]>("/accounts/expenses/categories"),
  });
}

export function ExpensesPage() {
  const t = useTranslations("Expenses");
  const navT = useTranslations("Nav");
  const documentT = useTranslations("Documents");
  const listT = useTranslations("List");
  const tableT = useTranslations("Table");
  const usersT = useTranslations("Users");
  const format = useFormatters();
  const expenseLabel = useExpenseLabel();
  const { permissions } = useSession();
  const mayCreate =
    permissions.includes("accounts.create") && permissions.includes("accounts.post");
  const seesSummary =
    permissions.includes("reports.view") &&
    permissions.includes("profit.view") &&
    (permissions.includes("orders.view") || permissions.includes("invoices.view"));

  const [params, change] = useListParams();
  const [addOpen, setAddOpen] = useState(false);

  const to = params.get("to") ?? today();
  const from = params.get("from") ?? `${to.slice(0, 7)}-01`;
  const listParams = new URLSearchParams(params);
  listParams.set("type", "EXPENSE");
  listParams.set("from", from);
  listParams.set("to", to);

  const summaryParams = new URLSearchParams({ from, to });
  const categories = useExpenseCategories();
  const entries = entriesApi.useList(listParams);
  const netSummary = useFinanceNetProfitSummary(summaryParams.toString());
  const offset = entries.data ? (entries.data.page - 1) * entries.data.pageSize : 0;

  const summaryData = seesSummary ? netSummary.data : undefined;
  const topCategory = summaryData?.expenseRows[0];

  const columns: Column<Entry>[] = [
    {
      key: "serial",
      header: tableT("serial"),
      nowrap: true,
      cell: (_, index) => format.number(offset + index + 1),
    },
    {
      key: "title",
      header: t("expenseTitle"),
      cell: (row) => <TwoLines first={row.title} second={row.number} />,
    },
    {
      key: "category",
      header: t("category"),
      cell: (row) => {
        const debitLine = row.lines.find((line) => new Decimal(line.debit).gt(0));
        return debitLine ? expenseLabel(debitLine.account) : "–";
      },
    },
    {
      key: "account",
      header: t("paidFrom"),
      cell: (row) => {
        const creditLine = row.lines.find((line) => new Decimal(line.credit).gt(0));
        return creditLine ? expenseLabel(creditLine.account) : "–";
      },
    },
    {
      key: "date",
      header: documentT("date"),
      nowrap: true,
      cell: (row) => format.date(row.date),
    },
    {
      key: "status",
      header: usersT("status"),
      nowrap: true,
      cell: (row) => {
        if (row.status === "POSTED") return <Badge tone="success">{t("statuses.paid")}</Badge>;
        if (row.status === "REVERSED") return <Badge tone="danger">{t("statuses.reversed")}</Badge>;
        if (row.status === "CANCELLED") return <Badge tone="neutral">{t("statuses.cancelled")}</Badge>;
        return <Badge tone="warning">{t("statuses.pending")}</Badge>;
      },
    },
    {
      key: "amount",
      header: t("amount"),
      align: "end",
      nowrap: true,
      cell: (row) => format.money(row.amount),
    },
    {
      key: "actions",
      header: usersT("actions"),
      align: "end",
      nowrap: true,
      cell: (row) => <OpenLink href={`/accounts/${row.id}`} name={row.number} />,
    },
  ];

  return (
    <>
      <PageHeader
        title={navT("expenses")}
        actions={
          mayCreate && (
            <ActionBar>
              <Button onClick={() => setAddOpen(true)}>
                <Plus aria-hidden className="size-4" />
                {t("add")}
              </Button>
            </ActionBar>
          )
        }
      />

      <p className="-mt-3 mb-4 max-w-3xl text-sm text-muted">{t("salaryNote")}</p>

      <PeriodPresets
        from={from}
        to={to}
        onSelect={({ from: nextFrom, to: nextTo }) =>
          change({ from: nextFrom, to: nextTo, page: "1" })
        }
      />

      {summaryData && (() => {
        const cards = [
          {
            label: t("stats.totalExpenses"),
            value: format.money(summaryData.totalExpenses),
            note: t("stats.includesSalaries"),
          },
          {
            label: t("stats.officeExpenses"),
            value: format.money(summaryData.officeExpensesTotal),
            note: t("stats.officeHint"),
          },
          {
            label: t("stats.salaries"),
            value: format.money(summaryData.salariesTotal),
            note: t("stats.fromPayroll"),
          },
          {
            label: t("stats.topCategory"),
            value: topCategory ? format.money(topCategory.amount) : format.money("0.00"),
            note: topCategory ? expenseLabel(topCategory) : t("stats.noneYet"),
          },
        ];
        const longest = Math.max(...cards.map((card) => card.value.length));
        return (
          <div className="mb-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
            {cards.map((card) => (
              <StatCard key={card.label} {...card} oneLineFor={longest} />
            ))}
          </div>
        );
      })()}

      <ListPanel
        label={navT("expenses")}
        query={entries}
        onPage={(page) => change({ page: String(page) })}
        filtered={params.has("search") || params.has("accountId")}
        onClear={() => change({ search: "", accountId: "", page: "1" })}
        filters={
          <FilterBar
            search={params.get("search") ?? ""}
            searchHint={t("searchHint")}
            onSearch={(search) => change({ search, page: "1" })}
          >
            <SelectField
              label={t("category")}
              value={params.get("accountId") ?? ""}
              onChange={(event) => change({ accountId: event.target.value, page: "1" })}
              options={[
                { value: "", label: listT("all") },
                ...(categories.data ?? []).map((cat) => ({
                  value: cat.id,
                  label: expenseLabel(cat),
                })),
              ]}
            />
            <TextField
              label={listT("from")}
              type="date"
              value={from}
              max={to}
              onChange={(event) =>
                event.target.value && change({ from: event.target.value, to, page: "1" })
              }
            />
            <TextField
              label={listT("to")}
              type="date"
              value={to}
              min={from}
              onChange={(event) =>
                event.target.value && change({ from, to: event.target.value, page: "1" })
              }
            />
          </FilterBar>
        }
      >
        {(rows) => (
          <DataTable
            caption={navT("expenses")}
            columns={columns}
            rows={rows}
            rowKey={(row) => row.id}
          />
        )}
      </ListPanel>

      {addOpen && (
        <AddExpenseModal
          categories={categories.data ?? []}
          onClose={() => setAddOpen(false)}
        />
      )}
    </>
  );
}

function AddExpenseModal({
  categories,
  onClose,
}: {
  categories: ExpenseCategory[];
  onClose: () => void;
}) {
  const t = useTranslations("Expenses");
  const documentT = useTranslations("Documents");
  const commonT = useTranslations("Common");
  const errorText = useApiErrorText();
  const expenseLabel = useExpenseLabel();
  const queryClient = useQueryClient();
  const id = useNewId();
  const { data: moneyAccounts = [] } = useMoneyAccounts(true);
  const activeMoney = moneyAccounts.filter((account) => account.isActive);

  const [categoryAccountId, setCategoryAccountId] = useState("");
  const [accountId, setAccountId] = useState("");
  const [date, setDate] = useState(today());
  const [amount, setAmount] = useState("");
  const [title, setTitle] = useState("");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");

  const [addingCategory, setAddingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");

  const resolvedCategoryId = categories.some((cat) => cat.id === categoryAccountId)
    ? categoryAccountId
    : (categories[0]?.id ?? "");
  const resolvedAccountId = activeMoney.some((account) => account.id === accountId)
    ? accountId
    : (activeMoney[0]?.id ?? "");

  const addCategory = useMutation({
    mutationFn: async () =>
      api<ExpenseCategory>("/accounts/expenses/categories", {
        method: "POST",
        body: { name: newCategoryName.trim() },
      }),
    onSuccess: async (created) => {
      await queryClient.refetchQueries({ queryKey: ["accounts", "expenses", "categories"] });
      await queryClient.invalidateQueries({ queryKey: ["accounts"] });
      setCategoryAccountId(created.id);
      setNewCategoryName("");
      setAddingCategory(false);
    },
  });

  const save = useMutation({
    mutationFn: () =>
      api<{ id: string; number: string }>("/accounts/expenses", {
        method: "POST",
        body: {
          id,
          date,
          categoryAccountId: resolvedCategoryId,
          accountId: resolvedAccountId,
          amount: toAmount(amount),
          title: title.trim(),
          reference: reference.trim() || null,
          note: note.trim() || null,
        },
      }),
    onSuccess: () => {
      for (const key of ["accounts", "money-accounts", "reports", "dashboard"]) {
        queryClient.invalidateQueries({ queryKey: [key] });
      }
      onClose();
    },
  });

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    save.mutate();
  }

  return (
    <Modal title={t("add")} onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        {save.error && <Alert>{errorText(save.error)}</Alert>}
        {addCategory.error && <Alert>{errorText(addCategory.error)}</Alert>}

        <div className="space-y-2">
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <SelectField
                label={t("category")}
                value={resolvedCategoryId}
                onChange={(event) => setCategoryAccountId(event.target.value)}
                options={categories.map((cat) => ({
                  value: cat.id,
                  label: expenseLabel(cat),
                }))}
                required
              />
            </div>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setAddingCategory((open) => !open)}
              className="shrink-0"
            >
              <Plus aria-hidden className="size-4" />
              {t("newCategory")}
            </Button>
          </div>
          {addingCategory && (
            <div className="flex items-end gap-2 rounded-lg border border-border bg-surface-hover/40 p-3">
              <div className="flex-1">
                <TextField
                  label={t("categoryName")}
                  value={newCategoryName}
                  maxLength={80}
                  onChange={(event) => setNewCategoryName(event.target.value)}
                  placeholder={t("categoryPlaceholder")}
                />
              </div>
              <Button
                type="button"
                variant="secondary"
                disabled={addCategory.isPending || newCategoryName.trim().length < 2}
                onClick={() => addCategory.mutate()}
                className="shrink-0"
              >
                {t("addCategoryBtn")}
              </Button>
            </div>
          )}
        </div>

        <TextField
          label={t("expenseTitle")}
          value={title}
          maxLength={150}
          placeholder={t("titlePlaceholder")}
          onChange={(event) => setTitle(event.target.value)}
          required
          autoFocus
        />

        <div className="grid gap-4 sm:grid-cols-2">
          <AmountField
            label={t("amount")}
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            required
          />
          <TextField
            label={documentT("date")}
            type="date"
            max={today()}
            value={date}
            onChange={(event) => setDate(event.target.value)}
            required
          />
          <SelectField
            label={t("paidFrom")}
            value={resolvedAccountId}
            onChange={(event) => setAccountId(event.target.value)}
            options={activeMoney.map((account) => ({
              value: account.id,
              label: account.name,
            }))}
            required
          />
          <TextField
            label={t("reference")}
            value={reference}
            maxLength={100}
            placeholder={t("optionalHint")}
            onChange={(event) => setReference(event.target.value)}
          />
        </div>

        <TextAreaField
          label={documentT("note")}
          rows={2}
          maxLength={1000}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />

        <FormActions>
          <Button type="button" variant="secondary" onClick={onClose}>
            {commonT("cancel")}
          </Button>
          <Button
            type="submit"
            disabled={
              save.isPending ||
              !resolvedCategoryId ||
              !resolvedAccountId ||
              title.trim().length < 2 ||
              !amount
            }
          >
            {save.isPending ? t("saving") : t("save")}
          </Button>
        </FormActions>
      </form>
    </Modal>
  );
}

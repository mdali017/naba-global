"use client";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { type SubmitEvent, useState } from "react";
import { ActiveBadge } from "@/components/shared/active-badge";
import { ActiveField } from "@/components/shared/active-field";
import { type Column, DataTable } from "@/components/shared/data-table";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FormActions, Modal } from "@/components/ui/modal";
import { SelectField } from "@/components/ui/select-field";
import { TextField } from "@/components/ui/text-field";
import { textOf } from "@/lib/form";
import { useSession } from "@/lib/session-context";
import { useApiErrorText } from "@/lib/use-api-error-text";
import { useFormatters } from "@/lib/use-formatters";
import { AccountsTabs } from "./accounts-tabs";
import {
  type Account,
  type AccountInput,
  ownGroups,
  useAccountName,
  useChart,
  useSaveAccount,
} from "./api";

const types = ["ASSET", "LIABILITY", "EQUITY", "INCOME", "EXPENSE"] as const;

export function ChartPage() {
  const t = useTranslations("Accounts");
  const typeT = useTranslations("AccountTypes");
  const commonT = useTranslations("Common");
  const usersT = useTranslations("Users");
  const navT = useTranslations("Nav");
  const format = useFormatters();
  const accountName = useAccountName();
  const editable = useSession().permissions.includes("accounts.approve");
  const chart = useChart();
  const [dialog, setDialog] = useState<{ account?: Account }>();

  const columns: Column<Account>[] = [
    { key: "code", header: commonT("code"), cell: (row) => row.code },
    { key: "name", header: usersT("name"), cell: accountName },
    {
      key: "status",
      header: usersT("status"),
      cell: (row) => <ActiveBadge active={row.isActive} />,
    },
    { key: "balance", header: t("balance"), align: "end", cell: (row) => format.money(row.balance) },
  ];
  // Built-in accounts and cash boxes are not changed here.
  const isOwn = (row: Account) => !row.systemKey && row.group !== "money";
  const actions: Column<Account> = {
    key: "actions",
    header: usersT("actions"),
    align: "end",
    cell: (account) =>
      isOwn(account) ? (
        <Button
          variant="secondary"
          aria-label={usersT("editUser", { name: account.name })}
          onClick={() => setDialog({ account })}
        >
          {commonT("edit")}
        </Button>
      ) : (
        "–"
      ),
  };

  return (
    <>
      <PageHeader
        title={navT("accounts")}
        actions={
          editable && (
            <Button onClick={() => setDialog({})}>
              <Plus aria-hidden className="size-4" />
              {t("addAccount")}
            </Button>
          )
        }
      />
      <AccountsTabs />
      <p className="mb-4 max-w-2xl text-sm text-muted">{t("chartHint")}</p>
      <QueryState query={chart}>
        {(rows) => (
          <div className="space-y-4">
            {types.map((type) => {
              const ofType = rows.filter((row) => row.type === type);
              return (
                <Card key={type} title={typeT(type)}>
                  <DataTable
                    caption={typeT(type)}
                    columns={editable && ofType.some(isOwn) ? [...columns, actions] : columns}
                    rows={ofType}
                    rowKey={(row) => row.id}
                  />
                </Card>
              );
            })}
          </div>
        )}
      </QueryState>
      {dialog && <AccountDialog account={dialog.account} onClose={() => setDialog(undefined)} />}
    </>
  );
}

function AccountDialog({ account, onClose }: { account?: Account; onClose: () => void }) {
  const t = useTranslations("Accounts");
  const groupT = useTranslations("AccountGroups");
  const usersT = useTranslations("Users");
  const commonT = useTranslations("Common");
  const errorText = useApiErrorText();
  const save = useSaveAccount(account?.id);

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    save.mutate(
      {
        name: textOf(form, "name"),
        group: (account?.group ?? textOf(form, "group")) as AccountInput["group"],
        isActive: !account || form.has("isActive"),
      },
      { onSuccess: onClose },
    );
  }

  return (
    <Modal
      title={account ? usersT("editUser", { name: account.name }) : t("addAccount")}
      onClose={onClose}
    >
      <form onSubmit={submit} className="space-y-4">
        <SelectField
          label={t("group")}
          name="group"
          defaultValue={account?.group ?? "expense"}
          disabled={Boolean(account)}
          options={ownGroups.map((group) => ({ value: group, label: groupT(group) }))}
        />
        <TextField
          label={usersT("name")}
          hint={t("accountHint")}
          name="name"
          defaultValue={account?.name}
          minLength={2}
          maxLength={100}
          autoComplete="off"
          required
        />
        {account && <ActiveField active={account.isActive} />}
        {save.isError && <Alert>{errorText(save.error)}</Alert>}
        <FormActions>
          <Button variant="secondary" onClick={onClose}>
            {commonT("cancel")}
          </Button>
          <Button type="submit" disabled={save.isPending}>
            {commonT(save.isPending ? "saving" : "save")}
          </Button>
        </FormActions>
      </form>
    </Modal>
  );
}

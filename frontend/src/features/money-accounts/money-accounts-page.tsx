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
import { FormActions, Modal } from "@/components/ui/modal";
import { SelectField } from "@/components/ui/select-field";
import { TextField } from "@/components/ui/text-field";
import { SettingsTabs } from "@/features/settings/settings-tabs";
import { textOf } from "@/lib/form";
import { useSession } from "@/lib/session-context";
import { useApiErrorText } from "@/lib/use-api-error-text";
import {
  type MoneyAccount,
  type MoneyKind,
  moneyKinds,
  useMoneyAccounts,
  useSaveMoneyAccount,
} from "./api";

export function MoneyAccountsPage() {
  const t = useTranslations("MoneyAccounts");
  const kindT = useTranslations("MoneyKinds");
  const navT = useTranslations("Nav");
  const usersT = useTranslations("Users");
  const commonT = useTranslations("Common");
  const editable = useSession().permissions.includes("settings.create");
  const accounts = useMoneyAccounts();
  const [dialog, setDialog] = useState<{ account?: MoneyAccount }>();

  const columns: Column<MoneyAccount>[] = [
    { key: "name", header: usersT("name"), cell: (row) => row.name },
    { key: "kind", header: t("kind"), cell: (row) => kindT(row.kind) },
    { key: "code", header: t("code"), cell: (row) => row.code },
    {
      key: "status",
      header: usersT("status"),
      cell: (row) => <ActiveBadge active={row.isActive} />,
    },
  ];
  if (editable) {
    columns.push({
      key: "actions",
      header: usersT("actions"),
      align: "end",
      cell: (account) => (
        <Button
          variant="secondary"
          aria-label={usersT("editUser", { name: account.name })}
          onClick={() => setDialog({ account })}
        >
          {commonT("edit")}
        </Button>
      ),
    });
  }

  return (
    <>
      <PageHeader
        title={navT("settings")}
        actions={
          editable && (
            <Button onClick={() => setDialog({})}>
              <Plus aria-hidden className="size-4" />
              {t("add")}
            </Button>
          )
        }
      />
      <SettingsTabs />
      <section
        aria-label={t("title")}
        className="rounded-xl border border-border bg-surface p-4 sm:p-5"
      >
        <p className="mb-4 max-w-2xl text-sm text-muted">{t("text")}</p>
        <QueryState query={accounts}>
          {(rows) => (
            <DataTable
              caption={t("title")}
              columns={columns}
              rows={rows}
              rowKey={(row) => row.id}
            />
          )}
        </QueryState>
      </section>
      {dialog && <AccountDialog account={dialog.account} onClose={() => setDialog(undefined)} />}
    </>
  );
}

function AccountDialog({ account, onClose }: { account?: MoneyAccount; onClose: () => void }) {
  const t = useTranslations("MoneyAccounts");
  const kindT = useTranslations("MoneyKinds");
  const usersT = useTranslations("Users");
  const commonT = useTranslations("Common");
  const errorText = useApiErrorText();
  const save = useSaveMoneyAccount(account?.id);
  const isFixed = account?.isBuiltIn ?? false;

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    save.mutate(
      {
        name: textOf(form, "name"),
        kind: isFixed ? account!.kind : (textOf(form, "kind") as MoneyKind),
        isActive: !account || isFixed || form.has("isActive"),
      },
      { onSuccess: onClose },
    );
  }

  return (
    <Modal
      title={account ? usersT("editUser", { name: account.name }) : t("add")}
      onClose={onClose}
    >
      <form onSubmit={submit} className="space-y-4">
        <TextField
          label={usersT("name")}
          hint={t("nameHint")}
          name="name"
          defaultValue={account?.name}
          minLength={2}
          maxLength={100}
          autoComplete="off"
          required
        />
        <SelectField
          label={t("kind")}
          name="kind"
          defaultValue={account?.kind ?? "BANK"}
          disabled={isFixed}
          options={moneyKinds.map((kind) => ({ value: kind, label: kindT(kind) }))}
        />
        {account && !isFixed && <ActiveField active={account.isActive} />}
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

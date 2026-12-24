"use client";

import { useTranslations } from "next-intl";
import { type SubmitEvent, useState } from "react";
import { type Column, DataTable } from "@/components/shared/data-table";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FormActions, Modal } from "@/components/ui/modal";
import { SelectField } from "@/components/ui/select-field";
import { TextField } from "@/components/ui/text-field";
import { useSession } from "@/lib/session-context";
import { useApiErrorText } from "@/lib/use-api-error-text";
import { useFormatters } from "@/lib/use-formatters";
import { type Numbering, type NumberingInput, useNumbering, useSaveNumbering } from "./api";
import { SettingsTabs } from "./settings-tabs";

const preview = ({ prefix, digits, nextNumber }: NumberingInput) =>
  prefix + String(nextNumber).padStart(digits, "0");

export function NumberingPage() {
  const t = useTranslations("Settings");
  const typeT = useTranslations("DocumentTypes");
  const navT = useTranslations("Nav");
  const usersT = useTranslations("Users");
  const commonT = useTranslations("Common");
  const editable = useSession().permissions.includes("settings.create");
  const numbering = useNumbering();
  const [editing, setEditing] = useState<Numbering>();
  const nameOf = ({ type }: Numbering) => typeT(type as "invoice");

  const columns: Column<Numbering>[] = [
    { key: "type", header: t("document"), cell: nameOf },
    { key: "next", header: t("nextNumber"), cell: preview },
  ];
  if (editable) {
    columns.push({
      key: "actions",
      header: usersT("actions"),
      align: "end",
      cell: (row) => (
        <Button
          variant="secondary"
          aria-label={usersT("editUser", { name: nameOf(row) })}
          onClick={() => setEditing(row)}
        >
          {commonT("edit")}
        </Button>
      ),
    });
  }

  return (
    <>
      <PageHeader title={navT("settings")} />
      <SettingsTabs />
      <section
        aria-label={t("numberingTab")}
        className="rounded-xl border border-border bg-surface p-4 sm:p-5"
      >
        <QueryState query={numbering}>
          {(rows) => (
            <DataTable
              caption={t("numberingTab")}
              columns={columns}
              rows={rows}
              rowKey={(row) => row.type}
              emptyText=""
            />
          )}
        </QueryState>
      </section>
      {editing && (
        <NumberingDialog
          numbering={editing}
          name={nameOf(editing)}
          onClose={() => setEditing(undefined)}
        />
      )}
    </>
  );
}

type NumberingDialogProps = { numbering: Numbering; name: string; onClose: () => void };

function NumberingDialog({ numbering, name, onClose }: NumberingDialogProps) {
  const t = useTranslations("Settings");
  const usersT = useTranslations("Users");
  const commonT = useTranslations("Common");
  const errorText = useApiErrorText();
  const format = useFormatters();
  const save = useSaveNumbering(numbering.type);
  const [input, setInput] = useState<NumberingInput>(numbering);

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const { prefix, digits, nextNumber } = input;
    save.mutate({ prefix, digits, nextNumber }, { onSuccess: onClose });
  }

  return (
    <Modal title={usersT("editUser", { name })} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <TextField
          label={t("prefix")}
          hint={t("prefixHint")}
          value={input.prefix}
          onChange={(event) => setInput({ ...input, prefix: event.target.value })}
          pattern="[A-Za-z0-9\-]*"
          maxLength={12}
          autoComplete="off"
        />
        <SelectField
          label={t("digits")}
          value={input.digits}
          onChange={(event) => setInput({ ...input, digits: Number(event.target.value) })}
          options={[3, 4, 5, 6, 7, 8].map((digits) => ({
            value: String(digits),
            label: format.number(digits),
          }))}
        />
        <TextField
          label={t("nextNumber")}
          hint={t("nextNumberHint")}
          type="number"
          min={numbering.nextNumber}
          max={99_999_999}
          value={input.nextNumber || ""}
          onChange={(event) => setInput({ ...input, nextNumber: Number(event.target.value) })}
          required
        />
        <p className="text-sm">
          {t("preview")} <strong className="font-semibold">{preview(input)}</strong>
        </p>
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

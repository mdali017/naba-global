"use client";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { type SubmitEvent, useState } from "react";
import { type Column, DataTable } from "@/components/shared/data-table";
import { FilterBar } from "@/components/shared/filter-bar";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { FormActions, Modal } from "@/components/ui/modal";
import { SelectField } from "@/components/ui/select-field";
import { TextField } from "@/components/ui/text-field";
import {
  type MasterKind,
  masterKinds,
  type MasterValue,
  useDeleteMaster,
  useMasters,
  useSaveMaster,
} from "@/features/masters/api";
import { textOf } from "@/lib/form";
import { useSession } from "@/lib/session-context";
import { useApiErrorText } from "@/lib/use-api-error-text";
import { useListParams } from "@/lib/use-list-params";
import { SettingsTabs } from "./settings-tabs";

export function ListsPage() {
  const t = useTranslations("Settings");
  const kindT = useTranslations("MasterKinds");
  const navT = useTranslations("Nav");
  const usersT = useTranslations("Users");
  const listT = useTranslations("List");
  const tableT = useTranslations("Table");
  const statusT = useTranslations("UserStatus");
  const commonT = useTranslations("Common");
  const editable = useSession().permissions.includes("settings.create");
  const [params, change] = useListParams();
  const kind = masterKinds.find((item) => item === params.get("list")) ?? "category";
  const search = params.get("search") ?? "";
  const values = useMasters(kind);
  const [dialog, setDialog] = useState<{ value?: MasterValue }>();

  const columns: Column<MasterValue>[] = [
    { key: "name", header: usersT("name"), cell: (row) => row.name },
    {
      key: "status",
      header: usersT("status"),
      cell: ({ isActive }) => (
        <Badge tone={isActive ? "success" : "neutral"}>
          {statusT(isActive ? "active" : "inactive")}
        </Badge>
      ),
    },
  ];
  if (editable) {
    columns.push({
      key: "actions",
      header: usersT("actions"),
      align: "end",
      cell: (value) => (
        <Button
          variant="secondary"
          aria-label={usersT("editUser", { name: value.name })}
          onClick={() => setDialog({ value })}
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
              {t("addEntry")}
            </Button>
          )
        }
      />
      <SettingsTabs />
      <section
        aria-label={kindT(kind)}
        className="rounded-xl border border-border bg-surface p-4 sm:p-5"
      >
        <FilterBar
          search={search}
          searchHint={usersT("name")}
          onSearch={(text) => change({ search: text })}
        >
          <SelectField
            label={t("list")}
            value={kind}
            onChange={(event) => change({ list: event.target.value, search: "" })}
            options={masterKinds.map((value) => ({ value, label: kindT(value) }))}
          />
        </FilterBar>
        <QueryState query={values}>
          {(rows) => (
            <DataTable
              caption={kindT(kind)}
              columns={columns}
              rows={rows.filter((row) => row.name.toLowerCase().includes(search.toLowerCase()))}
              rowKey={(row) => row.id}
              emptyText={search ? listT("noMatches") : tableT("empty")}
            />
          )}
        </QueryState>
      </section>
      {dialog && (
        <MasterDialog kind={kind} value={dialog.value} onClose={() => setDialog(undefined)} />
      )}
    </>
  );
}

type MasterDialogProps = { kind: MasterKind; value?: MasterValue; onClose: () => void };

function MasterDialog({ kind, value, onClose }: MasterDialogProps) {
  const t = useTranslations("Settings");
  const kindT = useTranslations("MasterKinds");
  const usersT = useTranslations("Users");
  const commonT = useTranslations("Common");
  const errorText = useApiErrorText();
  const save = useSaveMaster(kind, value?.id);
  const remove = useDeleteMaster(kind);
  const pending = save.isPending || remove.isPending;
  const error = save.error ?? remove.error;

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    remove.reset();
    save.mutate(
      { name: textOf(form, "name"), isActive: !value || form.has("isActive") },
      { onSuccess: onClose },
    );
  }

  return (
    <Modal
      title={value ? usersT("editUser", { name: value.name }) : t("addTo", { list: kindT(kind) })}
      onClose={onClose}
    >
      <form onSubmit={submit} className="space-y-4">
        <TextField
          label={usersT("name")}
          name="name"
          defaultValue={value?.name}
          maxLength={80}
          autoComplete="off"
          required
        />
        {value && (
          <div>
            <Checkbox label={t("inUse")} name="isActive" defaultChecked={value.isActive} />
            <p className="text-sm text-muted">{t("inUseHint")}</p>
          </div>
        )}
        {error && <Alert>{errorText(error)}</Alert>}
        <FormActions>
          {value && (
            <Button
              variant="danger"
              disabled={pending}
              onClick={() => {
                save.reset();
                remove.mutate(value.id, { onSuccess: onClose });
              }}
              className="sm:mr-auto"
            >
              {commonT("delete")}
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            {commonT("cancel")}
          </Button>
          <Button type="submit" disabled={pending}>
            {commonT(save.isPending ? "saving" : "save")}
          </Button>
        </FormActions>
      </form>
    </Modal>
  );
}

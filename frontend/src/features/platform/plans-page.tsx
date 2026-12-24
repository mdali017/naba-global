"use client";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { type SubmitEvent, useState } from "react";
import { type Column, DataTable } from "@/components/shared/data-table";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { FormActions, Modal } from "@/components/ui/modal";
import { TextField } from "@/components/ui/text-field";
import { textOf } from "@/lib/form";
import { useApiErrorText } from "@/lib/use-api-error-text";
import { useFormatters } from "@/lib/use-formatters";
import { optionalModules, type Plan, useDeletePlan, usePlans, useSavePlan } from "./api";

export function PlansPage() {
  const t = useTranslations("Platform");
  const navT = useTranslations("Nav");
  const usersT = useTranslations("Users");
  const tableT = useTranslations("Table");
  const commonT = useTranslations("Common");
  const format = useFormatters();
  const plans = usePlans();
  const [dialog, setDialog] = useState<{ plan?: Plan }>();

  const columns: Column<Plan>[] = [
    { key: "name", header: t("planName"), cell: (row) => row.name },
    {
      key: "limit",
      header: t("userLimit"),
      cell: (row) => (row.userLimit ? format.number(row.userLimit) : t("noLimit")),
    },
    {
      key: "modules",
      header: t("modulesOff"),
      cell: (row) =>
        row.disabledModules.map((module) => navT(module as "production")).join(", ") || "–",
    },
    {
      key: "companies",
      header: t("companiesCount"),
      align: "end",
      cell: (row) => format.number(row.companies),
    },
    {
      key: "actions",
      header: usersT("actions"),
      align: "end",
      cell: (plan) => (
        <Button
          variant="secondary"
          aria-label={usersT("editUser", { name: plan.name })}
          onClick={() => setDialog({ plan })}
        >
          {commonT("edit")}
        </Button>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title={navT("plans")}
        actions={
          <Button onClick={() => setDialog({})}>
            <Plus aria-hidden className="size-4" />
            {t("addPlan")}
          </Button>
        }
      />
      <section
        aria-label={navT("plans")}
        className="rounded-xl border border-border bg-surface p-4 sm:p-5"
      >
        <QueryState query={plans}>
          {(rows) => (
            <DataTable
              caption={navT("plans")}
              columns={columns}
              rows={rows}
              rowKey={(row) => row.id}
              emptyText={tableT("empty")}
            />
          )}
        </QueryState>
      </section>
      {dialog && <PlanDialog plan={dialog.plan} onClose={() => setDialog(undefined)} />}
    </>
  );
}

function PlanDialog({ plan, onClose }: { plan?: Plan; onClose: () => void }) {
  const t = useTranslations("Platform");
  const navT = useTranslations("Nav");
  const usersT = useTranslations("Users");
  const commonT = useTranslations("Common");
  const errorText = useApiErrorText();
  const save = useSavePlan(plan?.id);
  const remove = useDeletePlan();
  const pending = save.isPending || remove.isPending;
  const error = save.error ?? remove.error;

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    remove.reset();
    save.mutate(
      {
        name: textOf(form, "name"),
        userLimit: Number(form.get("userLimit")) || null,
        disabledModules: form.getAll("disabledModules").map(String),
      },
      { onSuccess: onClose },
    );
  }

  return (
    <Modal title={plan ? usersT("editUser", { name: plan.name }) : t("addPlan")} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <TextField
          label={t("planName")}
          name="name"
          defaultValue={plan?.name}
          minLength={2}
          maxLength={60}
          autoComplete="off"
          required
        />
        <TextField
          label={t("userLimit")}
          hint={t("planLimitHint")}
          name="userLimit"
          type="number"
          min={1}
          max={100_000}
          defaultValue={plan?.userLimit ?? ""}
        />
        <fieldset>
          <legend className="text-sm font-medium">{t("modulesOff")}</legend>
          <div className="mt-1 grid gap-x-4 sm:grid-cols-2">
            {optionalModules.map((module) => (
              <Checkbox
                key={module}
                label={navT(module)}
                name="disabledModules"
                value={module}
                defaultChecked={plan?.disabledModules.includes(module)}
              />
            ))}
          </div>
        </fieldset>
        {error && <Alert>{errorText(error)}</Alert>}
        <FormActions>
          {plan && (
            <Button
              variant="danger"
              disabled={pending}
              onClick={() => {
                save.reset();
                remove.mutate(plan.id, { onSuccess: onClose });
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

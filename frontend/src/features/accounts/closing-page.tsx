"use client";

import { useTranslations } from "next-intl";
import type { SubmitEvent } from "react";
import { DataTable } from "@/components/shared/data-table";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FormActions } from "@/components/ui/modal";
import { TextField } from "@/components/ui/text-field";
import { addDays, today } from "@/lib/dates";
import { optionalOf, textOf } from "@/lib/form";
import { useSession } from "@/lib/session-context";
import { useApiErrorText } from "@/lib/use-api-error-text";
import { useFormatters } from "@/lib/use-formatters";
import { AccountsTabs } from "./accounts-tabs";
import { type Closing, useCloseBooks, useClosing } from "./api";

export function ClosingPage() {
  const navT = useTranslations("Nav");
  const closing = useClosing();
  return (
    <>
      <PageHeader title={navT("accounts")} />
      <AccountsTabs />
      <QueryState query={closing}>
        {(data) => <State key={data.closedThrough} closing={data} />}
      </QueryState>
    </>
  );
}

function State({ closing }: { closing: Closing }) {
  const t = useTranslations("Accounts");
  const checkT = useTranslations("BookChecks");
  const documentT = useTranslations("Documents");
  const usersT = useTranslations("Users");
  const errorText = useApiErrorText();
  const format = useFormatters();
  const mayClose = useSession().permissions.includes("accounts.approve");
  const close = useCloseBooks();
  const { closedThrough, next, waiting, checks } = closing;

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    close.mutate({ through: optionalOf(form, "through"), reason: textOf(form, "reason") });
  }

  return (
    <div className="space-y-4">
      <Card title={t("closingTab")}>
        <p className="text-lg font-semibold">
          {closedThrough
            ? t("closedThrough", { date: format.date(closedThrough) })
            : t("nothingClosed")}
        </p>
        <p className="mt-1 max-w-2xl text-sm text-muted">{t("closingText")}</p>
        {waiting > 0 && (
          <p className="mt-3 rounded-lg bg-warning-soft px-3 py-2.5 text-sm text-warning">
            {t("waiting", { count: format.number(waiting), date: format.date(next) })}
          </p>
        )}
        {mayClose && (
          <form onSubmit={submit} className="mt-4 space-y-4">
            <div className="grid gap-4 md:grid-cols-2">
              <TextField
                label={t("closeThrough")}
                hint={t("closeHint")}
                name="through"
                type="date"
                max={addDays(today(), -1)}
                defaultValue={!closedThrough || next > closedThrough ? next : closedThrough}
              />
              <TextField
                label={documentT("reason")}
                name="reason"
                minLength={3}
                maxLength={300}
                autoComplete="off"
                required
              />
            </div>
            {close.isError && <Alert>{errorText(close.error)}</Alert>}
            <FormActions>
              <Button type="submit" disabled={close.isPending}>
                {t("saveClosing")}
              </Button>
            </FormActions>
          </form>
        )}
      </Card>
      <Card title={t("checksTitle")}>
        <p className="mb-4 max-w-2xl text-sm text-muted">{t("checksText")}</p>
        <DataTable
          caption={t("checksTitle")}
          columns={[
            { key: "what", header: t("compared"), cell: (row) => checkT(row.key) },
            {
              key: "state",
              header: usersT("status"),
              cell: (row) => (
                <Badge tone={row.agrees ? "success" : "danger"}>
                  {t(row.agrees ? "agrees" : "differs")}
                </Badge>
              ),
            },
            {
              key: "books",
              header: t("inBooks"),
              align: "end",
              cell: (row) => format.money(row.books),
            },
            {
              key: "lists",
              header: t("inLists"),
              align: "end",
              cell: (row) => format.money(row.lists),
            },
          ]}
          rows={checks}
          rowKey={(row) => row.key}
        />
      </Card>
    </div>
  );
}

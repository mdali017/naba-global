"use client";

import { useTranslations } from "next-intl";
import type { SubmitEvent } from "react";
import { type Column, DataTable } from "@/components/shared/data-table";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SelectField } from "@/components/ui/select-field";
import { TextField } from "@/components/ui/text-field";
import { textOf } from "@/lib/form";
import { useApiErrorText } from "@/lib/use-api-error-text";
import { useFormatters } from "@/lib/use-formatters";
import {
  type SupportGrant,
  useGrantSupport,
  useRevokeSupport,
  useSupportGrants,
} from "./api";
import { SettingsTabs } from "./settings-tabs";

export function SupportPage() {
  const t = useTranslations("Settings");
  const navT = useTranslations("Nav");
  const usersT = useTranslations("Users");
  const tableT = useTranslations("Table");
  const errorText = useApiErrorText();
  const format = useFormatters();
  const grants = useSupportGrants();
  const grant = useGrantSupport();
  const revoke = useRevokeSupport();
  // As of the last time the list was fetched, which is after every change.
  const isOpen = ({ revokedAt, expiresAt }: SupportGrant) =>
    !revokedAt && new Date(expiresAt).getTime() > grants.dataUpdatedAt;

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const form = new FormData(element);
    grant.mutate(
      { reason: textOf(form, "reason"), hours: Number(form.get("hours")) },
      { onSuccess: () => element.reset() },
    );
  }

  const columns: Column<SupportGrant>[] = [
    { key: "reason", header: t("supportReason"), cell: (row) => row.reason },
    { key: "by", header: t("by"), cell: (row) => row.user.name },
    { key: "until", header: t("until"), cell: (row) => format.dateTime(row.revokedAt ?? row.expiresAt) },
    {
      key: "status",
      header: usersT("status"),
      cell: (row) => (
        <Badge tone={isOpen(row) ? "info" : "neutral"}>{t(isOpen(row) ? "open" : "ended")}</Badge>
      ),
    },
    {
      key: "actions",
      header: usersT("actions"),
      align: "end",
      cell: (row) =>
        isOpen(row) && (
          <Button
            variant="danger"
            disabled={revoke.isPending}
            onClick={() => revoke.mutate(row.id)}
          >
            {t("end")}
          </Button>
        ),
    },
  ];

  return (
    <>
      <PageHeader title={navT("settings")} />
      <SettingsTabs />
      <div className="space-y-4">
        <Card title={t("supportTab")}>
          <p className="mb-4 max-w-2xl text-sm text-muted">{t("supportText")}</p>
          <form
            onSubmit={submit}
            className="grid items-end gap-4 md:grid-cols-[1fr_12rem_auto]"
          >
            <TextField
              label={t("supportReason")}
              name="reason"
              minLength={5}
              maxLength={300}
              autoComplete="off"
              required
            />
            <SelectField
              label={t("supportHours")}
              name="hours"
              defaultValue="4"
              options={[1, 4, 24, 72].map((hours) => ({
                value: String(hours),
                label: t("hours", { count: format.number(hours) }),
              }))}
            />
            <Button type="submit" disabled={grant.isPending}>
              {t("allow")}
            </Button>
          </form>
          {grant.isError && (
            <div className="mt-4">
              <Alert>{errorText(grant.error)}</Alert>
            </div>
          )}
        </Card>
        <Card title={t("earlier")}>
          <QueryState query={grants}>
            {(rows) => (
              <DataTable
                caption={t("earlier")}
                columns={columns}
                rows={rows}
                rowKey={(row) => row.id}
                emptyText={tableT("empty")}
              />
            )}
          </QueryState>
        </Card>
      </div>
    </>
  );
}

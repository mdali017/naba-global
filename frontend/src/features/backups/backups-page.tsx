"use client";

import { useTranslations } from "next-intl";
import { type Column, DataTable } from "@/components/shared/data-table";
import { ListPanel } from "@/components/shared/list-panel";
import { OpenLink } from "@/components/shared/open-link";
import { PageHeader } from "@/components/shared/page-header";
import { TwoLines } from "@/components/shared/two-lines";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SettingsTabs } from "@/features/settings/settings-tabs";
import { useSession } from "@/lib/session-context";
import { useApiErrorText } from "@/lib/use-api-error-text";
import { useFormatters } from "@/lib/use-formatters";
import { useListParams } from "@/lib/use-list-params";
import { type Backup, type RestoreRequest, useBackups, useMakeBackup } from "./api";
import { BackupStatus, RestoreState, useSizeText } from "./backup-status";

/** Whether the records of the company are safe, and the way back to an earlier moment. */
export function BackupsPage() {
  const t = useTranslations("Backups");
  const navT = useTranslations("Nav");
  const tableT = useTranslations("Table");
  const usersT = useTranslations("Users");
  const errorText = useApiErrorText();
  const format = useFormatters();
  const sizeText = useSizeText();
  const mayChange = useSession().permissions.includes("settings.create");
  const [params, change] = useListParams();
  const backups = useBackups(params);
  const offset = backups.data ? (backups.data.page - 1) * backups.data.pageSize : 0;
  const make = useMakeBackup();
  const { isReady = true, keepDays = 30, requests = [], rows = [] } = backups.data ?? {};
  const isBusy = rows.some(({ status }) => status === "RUNNING");

  const columns: Column<Backup>[] = [
    {
      key: "serial",
      header: tableT("serial"),
      nowrap: true,
      cell: (_, index) => format.number(offset + index + 1),
    },
    { key: "time", header: t("time"), nowrap: true, cell: (row) => format.dateTime(row.startedAt) },
    { key: "by", header: t("by"), cell: (row) => row.by ?? t("nightly") },
    { key: "status", header: usersT("status"), cell: (row) => <BackupStatus {...row} /> },
    { key: "size", header: t("size"), align: "end", cell: (row) => sizeText(row.size) },
    {
      key: "actions",
      header: usersT("actions"),
      align: "end",
      cell: (row) =>
        row.status === "DONE" && (
          <OpenLink
            href={`/settings/backups/${row.id}`}
            name={t("one", { time: format.dateTime(row.startedAt) })}
          />
        ),
    },
  ];
  const requestColumns: Column<RestoreRequest>[] = [
    {
      key: "backup",
      header: t("backup"),
      nowrap: true,
      cell: (row) => format.dateTime(row.takenAt),
    },
    {
      key: "asked",
      header: t("asked"),
      cell: (row) => <TwoLines first={row.by ?? "–"} second={format.dateTime(row.createdAt)} />,
    },
    { key: "reason", header: t("reason"), cell: (row) => row.reason },
    { key: "status", header: usersT("status"), cell: (row) => <RestoreState {...row} /> },
  ];

  return (
    <>
      <PageHeader title={navT("settings")} />
      <SettingsTabs />
      <div className="space-y-4">
        <Card title={t("title")}>
          <p className="mb-4 max-w-2xl text-sm text-muted">
            {t("text", { days: format.number(keepDays) })}
          </p>
          {isReady ? (
            mayChange && (
              <Button disabled={make.isPending || isBusy} onClick={() => make.mutate(undefined)}>
                {t(isBusy ? "making" : "make")}
              </Button>
            )
          ) : (
            <Alert>{t("notReady")}</Alert>
          )}
          {make.isError && (
            <div className="mt-4">
              <Alert>{errorText(make.error)}</Alert>
            </div>
          )}
        </Card>
        <ListPanel
          label={t("title")}
          query={backups}
          filters={null}
          filtered={false}
          onClear={() => {}}
          onPage={(page) => change({ page: String(page) })}
        >
          {(found) => (
            <DataTable
              caption={t("title")}
              columns={columns}
              rows={found}
              rowKey={(row) => row.id}
            />
          )}
        </ListPanel>
        {requests.length > 0 && (
          <Card title={t("requests")}>
            <DataTable
              caption={t("requests")}
              columns={requestColumns}
              rows={requests}
              rowKey={(row) => row.id}
            />
          </Card>
        )}
      </div>
    </>
  );
}

"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { type Column, DataTable } from "@/components/shared/data-table";
import { ListPanel } from "@/components/shared/list-panel";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { AuditDialog } from "@/features/audit-log/audit-dialog";
import { useActionName } from "@/features/audit-log/use-action-name";
import { useFormatters } from "@/lib/use-formatters";
import { useListParams } from "@/lib/use-list-params";
import { type Activity, useActivity } from "./api";

/** What the platform team did, in all companies. */
export function ActivityPage() {
  const t = useTranslations("AuditLog");
  const platformT = useTranslations("Platform");
  const navT = useTranslations("Nav");
  const tableT = useTranslations("Table");
  const usersT = useTranslations("Users");
  const format = useFormatters();
  const actionName = useActionName();
  const [params, change] = useListParams();
  const activity = useActivity(params);
  const offset = activity.data ? (activity.data.page - 1) * activity.data.pageSize : 0;
  const [open, setOpen] = useState<Activity>();

  const columns: Column<Activity>[] = [
    {
      key: "serial",
      header: tableT("serial"),
      nowrap: true,
      cell: (_, index) => format.number(offset + index + 1),
    },
    { key: "time", header: t("time"), cell: (row) => format.dateTime(row.createdAt) },
    { key: "actor", header: t("person"), cell: (row) => row.actor?.name ?? t("system") },
    { key: "action", header: t("action"), cell: (row) => actionName(row.action) },
    { key: "company", header: platformT("company"), cell: (row) => row.company?.name ?? "–" },
    {
      key: "actions",
      header: usersT("actions"),
      align: "end",
      cell: (row) => (
        <Button variant="secondary" onClick={() => setOpen(row)}>
          {t("details")}
        </Button>
      ),
    },
  ];

  return (
    <>
      <PageHeader title={navT("activity")} />
      <ListPanel
        label={navT("activity")}
        query={activity}
        onPage={(page) => change({ page: String(page) })}
        filtered={false}
        onClear={() => {}}
        filters={null}
      >
        {(rows) => (
          <DataTable
            caption={navT("activity")}
            columns={columns}
            rows={rows}
            rowKey={(row) => row.id}
          />
        )}
      </ListPanel>
      {open && <AuditDialog record={open} onClose={() => setOpen(undefined)} />}
    </>
  );
}

"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { type Column, DataTable } from "@/components/shared/data-table";
import { Filters } from "@/components/shared/filter-bar";
import { ListPanel } from "@/components/shared/list-panel";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { SelectField } from "@/components/ui/select-field";
import { TextField } from "@/components/ui/text-field";
import { useFormatters } from "@/lib/use-formatters";
import { useListParams } from "@/lib/use-list-params";
import { type AuditRecord, useAuditActors, useAuditLog } from "./api";
import { AuditDialog } from "./audit-dialog";
import { useActionName } from "./use-action-name";

const areas = [
  "auth",
  "user",
  "role",
  "settings",
  "master",
  "product",
  "dealer",
  "supplier",
  "employee",
  "purchaseOrder",
  "goodsReceipt",
  "purchaseReturn",
  "supplierBill",
  "supplierPayment",
  "stockAdjustment",
  "production",
  "moneyAccount",
  "file",
  "export",
  "platform",
  "support",
] as const;

export function AuditLogPage() {
  const t = useTranslations("AuditLog");
  const areaT = useTranslations("AuditAreas");
  const documentT = useTranslations("DocumentTypes");
  const navT = useTranslations("Nav");
  const listT = useTranslations("List");
  const tableT = useTranslations("Table");
  const usersT = useTranslations("Users");
  const format = useFormatters();
  const actionName = useActionName();
  const [params, change] = useListParams();
  const records = useAuditLog(params);
  const offset = records.data ? (records.data.page - 1) * records.data.pageSize : 0;
  const actors = useAuditActors();
  const [open, setOpen] = useState<AuditRecord>();

  /** What the record is about, in words, when the record knows it. */
  function subjectOf({ before, after, targetType, targetId }: AuditRecord) {
    const name = after?.name ?? before?.name;
    if (typeof name === "string") return name;
    return targetType === "numbering" ? documentT(targetId as "invoice") : "–";
  }

  const columns: Column<AuditRecord>[] = [
    {
      key: "serial",
      header: tableT("serial"),
      nowrap: true,
      cell: (_, index) => format.number(offset + index + 1),
    },
    { key: "time", header: t("time"), cell: (row) => format.dateTime(row.createdAt) },
    { key: "actor", header: t("person"), cell: (row) => row.actor?.name ?? t("system") },
    { key: "action", header: t("action"), cell: (row) => actionName(row.action) },
    { key: "subject", header: t("subject"), cell: subjectOf },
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
      <PageHeader title={navT("auditLog")} />
      <ListPanel
        label={navT("auditLog")}
        query={records}
        onPage={(page) => change({ page: String(page) })}
        filtered={["from", "to", "area", "actorId"].some((name) => params.has(name))}
        onClear={() => change({ from: "", to: "", area: "", actorId: "" })}
        filters={
          <Filters>
            <TextField
              label={listT("from")}
              type="date"
              value={params.get("from") ?? ""}
              max={params.get("to") ?? undefined}
              onChange={(event) => change({ from: event.target.value })}
            />
            <TextField
              label={listT("to")}
              type="date"
              value={params.get("to") ?? ""}
              min={params.get("from") ?? undefined}
              onChange={(event) => change({ to: event.target.value })}
            />
            <SelectField
              label={t("area")}
              value={params.get("area") ?? ""}
              onChange={(event) => change({ area: event.target.value })}
              options={[
                { value: "", label: listT("all") },
                ...areas.map((area) => ({ value: area, label: areaT(area) })),
              ]}
            />
            <SelectField
              label={t("person")}
              value={params.get("actorId") ?? ""}
              onChange={(event) => change({ actorId: event.target.value })}
              options={[
                { value: "", label: listT("all") },
                ...(actors.data ?? []).map(({ id, name }) => ({ value: id, label: name })),
              ]}
            />
            <SelectField
              label={listT("sortBy")}
              value={params.get("order") ?? "desc"}
              onChange={(event) => change({ order: event.target.value })}
              options={[
                { value: "desc", label: usersT("sort.createdAt:desc") },
                { value: "asc", label: usersT("sort.createdAt:asc") },
              ]}
            />
          </Filters>
        }
      >
        {(rows) => (
          <DataTable
            caption={navT("auditLog")}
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

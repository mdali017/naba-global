"use client";

import { useTranslations } from "next-intl";
import { type Column, DataTable } from "@/components/shared/data-table";
import { Modal } from "@/components/ui/modal";
import { useFormatters } from "@/lib/use-formatters";
import type { AuditRecord } from "./api";
import { useActionName } from "./use-action-name";

type Change = { field: string; before: unknown; after: unknown };

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export function AuditDialog({ record, onClose }: { record: AuditRecord; onClose: () => void }) {
  const t = useTranslations("AuditLog");
  const fieldT = useTranslations("AuditFields");
  const wordsT = useTranslations("AuditValues");
  const format = useFormatters();
  const actionName = useActionName();
  const { before, after, actor, createdAt, action, reason, ip } = record;

  const fields = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])];
  const all = fields.map((field) => ({ field, before: before?.[field], after: after?.[field] }));
  // After an edit only the differences matter. A new or deleted record shows everything it had.
  const changes = before && after ? all.filter((row) => !same(row.before, row.after)) : all;

  const show = (value: unknown): string => {
    if (value === null || value === undefined || value === "") return "–";
    if (typeof value === "boolean") return t(value ? "yes" : "no");
    if (Array.isArray(value)) return value.map(show).join(", ") || "–";
    if (typeof value === "object") return JSON.stringify(value);
    const text = String(value);
    return wordsT.has(text as "DRAFT") ? wordsT(text as "DRAFT") : text;
  };
  const columns: Column<Change>[] = [
    {
      key: "field",
      header: t("field"),
      cell: ({ field }) => (fieldT.has(field as "name") ? fieldT(field as "name") : field),
    },
  ];
  if (before) columns.push({ key: "before", header: t("before"), cell: (row) => show(row.before) });
  if (after) columns.push({ key: "after", header: t("after"), cell: (row) => show(row.after) });

  return (
    <Modal title={actionName(action)} onClose={onClose}>
      <dl className="mb-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        <dt className="text-muted">{t("time")}</dt>
        <dd>{format.dateTime(createdAt)}</dd>
        <dt className="text-muted">{t("person")}</dt>
        <dd className="wrap-anywhere">{actor?.name ?? t("system")}</dd>
        {ip && (
          <>
            <dt className="text-muted">{t("ip")}</dt>
            <dd>{ip}</dd>
          </>
        )}
        {reason && (
          <>
            <dt className="text-muted">{t("reason")}</dt>
            <dd className="wrap-anywhere">{reason}</dd>
          </>
        )}
      </dl>
      {(before || after) && (
        <DataTable
          caption={t("changes")}
          columns={columns}
          rows={changes}
          rowKey={(row) => row.field}
          emptyText={t("noChanges")}
        />
      )}
    </Modal>
  );
}

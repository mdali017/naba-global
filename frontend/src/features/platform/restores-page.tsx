"use client";

import { useTranslations } from "next-intl";
import { type Column, DataTable } from "@/components/shared/data-table";
import { DocumentActions } from "@/components/shared/document-actions";
import { Filters } from "@/components/shared/filter-bar";
import { ListPanel } from "@/components/shared/list-panel";
import { PageHeader } from "@/components/shared/page-header";
import { TextLink } from "@/components/shared/text-link";
import { TwoLines } from "@/components/shared/two-lines";
import { SelectField } from "@/components/ui/select-field";
import { RestoreState, useSizeText } from "@/features/backups/backup-status";
import { useFormatters } from "@/lib/use-formatters";
import { useListParams } from "@/lib/use-list-params";
import { type Restore, restoreStatuses, useDecideRestore, useRestores } from "./api";

/** Companies that want to go back to a backup. Nothing here says what is in it. */
export function RestoresPage() {
  const t = useTranslations("Platform");
  const backupsT = useTranslations("Backups");
  const navT = useTranslations("Nav");
  const listT = useTranslations("List");
  const tableT = useTranslations("Table");
  const usersT = useTranslations("Users");
  const format = useFormatters();
  const sizeText = useSizeText();
  const [params, change] = useListParams();
  const restores = useRestores(params);
  const offset = restores.data ? (restores.data.page - 1) * restores.data.pageSize : 0;

  const columns: Column<Restore>[] = [
    {
      key: "serial",
      header: tableT("serial"),
      nowrap: true,
      cell: (_, index) => format.number(offset + index + 1),
    },
    {
      key: "company",
      header: t("company"),
      cell: (row) => <TwoLines first={row.company.name} second={row.reason} />,
    },
    {
      key: "backup",
      header: backupsT("backup"),
      cell: (row) => (
        <TwoLines first={format.dateTime(row.takenAt)} second={sizeText(row.size)} />
      ),
    },
    {
      key: "asked",
      header: backupsT("asked"),
      cell: (row) => <TwoLines first={row.by ?? "–"} second={format.dateTime(row.createdAt)} />,
    },
    { key: "status", header: t("status"), cell: (row) => <RestoreState {...row} /> },
    {
      key: "actions",
      header: usersT("actions"),
      cell: (row) => <RestoreActions restore={row} />,
    },
  ];

  return (
    <>
      <PageHeader title={navT("restores")} />
      <p className="-mt-3 mb-4 max-w-3xl text-sm text-muted">{t("restoresText")}</p>
      <ListPanel
        label={navT("restores")}
        query={restores}
        onPage={(page) => change({ page: String(page) })}
        filtered={params.has("status")}
        onClear={() => change({ status: "" })}
        filters={
          <Filters>
            <SelectField
              label={t("status")}
              value={params.get("status") ?? ""}
              onChange={(event) => change({ status: event.target.value })}
              options={[
                { value: "", label: listT("all") },
                ...restoreStatuses.map((status) => ({
                  value: status,
                  label: backupsT(`restoreStatuses.${status}`),
                })),
              ]}
            />
          </Filters>
        }
      >
        {(rows) => (
          <DataTable
            caption={navT("restores")}
            columns={columns}
            rows={rows}
            rowKey={(row) => row.id}
          />
        )}
      </ListPanel>
    </>
  );
}

/** Deciding about a request, and later the way to both companies. */
function RestoreActions({ restore }: { restore: Restore }) {
  const t = useTranslations("Platform");
  const format = useFormatters();
  const act = useDecideRestore(restore.id);
  const { status, company, copy, takenAt } = restore;

  if (status === "PENDING") {
    return (
      <span className="flex flex-wrap justify-end gap-2 as-columns:justify-start">
        <DocumentActions
          act={act}
          actions={[
            {
              path: "approve",
              label: t("approve"),
              text: t("approveText", { company: company.name, time: format.dateTime(takenAt) }),
            },
            {
              path: "reject",
              label: t("reject"),
              text: t("rejectText"),
              variant: "danger",
              needsReason: true,
            },
          ]}
        />
      </span>
    );
  }
  if (!copy) return "–";
  return (
    <span className="flex flex-wrap justify-end gap-x-4 as-columns:justify-start">
      <TextLink href={`/platform/companies/${company.id}`}>{t("original")}</TextLink>
      <TextLink href={`/platform/companies/${copy.id}`}>{t("copy")}</TextLink>
    </span>
  );
}

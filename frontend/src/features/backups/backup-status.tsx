import { useTranslations } from "next-intl";
import { TwoLines } from "@/components/shared/two-lines";
import { Badge, type Tone } from "@/components/ui/badge";
import { useFormatters } from "@/lib/use-formatters";
import type { Backup, RestoreResult, RestoreStatus } from "./api";

const backupTones: Record<Backup["status"], Tone> = {
  RUNNING: "info",
  DONE: "success",
  FAILED: "danger",
};
const restoreTones: Record<RestoreStatus, Tone> = {
  PENDING: "warning",
  RUNNING: "info",
  REJECTED: "danger",
  DONE: "success",
  FAILED: "danger",
};

/** How a backup ended, and what went wrong. */
export function BackupStatus({ status, error }: Pick<Backup, "status" | "error">) {
  const t = useTranslations("Backups");
  return (
    <TwoLines
      first={<Badge tone={backupTones[status]}>{t(`statuses.${status}`)}</Badge>}
      second={error && t(`problems.${error}`)}
    />
  );
}

/** Where a request to restore stands, and why. */
export function RestoreState({ status, result }: { status: RestoreStatus; result: RestoreResult }) {
  const t = useTranslations("Backups");
  const format = useFormatters();
  const { reason, error, rows } = result ?? {};
  return (
    <TwoLines
      first={<Badge tone={restoreTones[status]}>{t(`restoreStatuses.${status}`)}</Badge>}
      second={
        reason ??
        (error && t(`problems.${error}`)) ??
        (rows !== undefined && t("doneText", { count: format.number(rows) }))
      }
    />
  );
}

/** The size of a file, short enough for a table. */
export function useSizeText() {
  const t = useTranslations("Backups");
  const format = useFormatters();
  return (bytes: number | null) => {
    if (bytes === null) return "–";
    const megabytes = bytes / 1_000_000;
    return megabytes >= 1
      ? t("megabytes", { count: format.number(Math.round(megabytes * 10) / 10) })
      : t("kilobytes", { count: format.number(Math.max(1, Math.round(bytes / 1000))) });
  };
}

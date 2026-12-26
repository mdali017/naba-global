"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type { SubmitEvent } from "react";
import { type Column, DataTable } from "@/components/shared/data-table";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { TextLink } from "@/components/shared/text-link";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { TextField } from "@/components/ui/text-field";
import { textOf } from "@/lib/form";
import type { AmountText } from "@/lib/formatters";
import { decimalOf, moneyText } from "@/lib/math";
import { useNewId } from "@/lib/new-id";
import { useSession } from "@/lib/session-context";
import { useApiErrorText } from "@/lib/use-api-error-text";
import { useFormatters } from "@/lib/use-formatters";
import { type BackupDetail, countKeys, figureKeys, useAskRestore, useBackup } from "./api";
import { BackupStatus, useSizeText } from "./backup-status";

type Compared = { key: string; label: string; then: string; now: string; since: string };

/** What is in a backup next to what there is now, and asking the platform to go back to it. */
export function BackupPage({ id }: { id: string }) {
  const t = useTranslations("Backups");
  const format = useFormatters();
  const sizeText = useSizeText();
  const mayChange = useSession().permissions.includes("settings.create");
  const backup = useBackup(id);
  const { data } = backup;

  return (
    <>
      <PageHeader
        title={data ? t("one", { time: format.dateTime(data.startedAt) }) : t("backup")}
        meta={
          data && (
            <>
              <BackupStatus {...data} />
              <span className="text-sm text-muted">{sizeText(data.size)}</span>
              <span className="text-sm">
                <TextLink href="/settings/backups">{t("all")}</TextLink>
              </span>
            </>
          )
        }
      />
      <QueryState query={backup}>
        {(detail) => (
          <div className="space-y-4">
            <Compare backup={detail} />
            {mayChange && detail.status === "DONE" && <GoBack backup={detail} />}
          </div>
        )}
      </QueryState>
    </>
  );
}

function Compare({ backup }: { backup: BackupDetail }) {
  const t = useTranslations("Backups");
  const format = useFormatters();
  const { then, now } = backup;
  if (!then || !now) return null;

  const signed = (text: string, isUp: boolean) => (isUp ? `+${text}` : text);
  const rows: Compared[] = countKeys.map((key) => {
    const difference = now.counts[key] - then.counts[key];
    return {
      key,
      label: t(`counts.${key}`),
      then: format.number(then.counts[key]),
      now: format.number(now.counts[key]),
      since: difference === 0 ? "–" : signed(format.number(difference), difference > 0),
    };
  });
  const [before, after] = [then.figures, now.figures];
  if (before && after) {
    rows.push(
      ...figureKeys.map((key) => {
        const difference = decimalOf(after[key]).minus(before[key]);
        return {
          key: `figure-${key}`,
          label: t(`figures.${key}`),
          then: format.money(before[key]),
          now: format.money(after[key]),
          since: difference.isZero()
            ? "–"
            : signed(format.money(moneyText(difference) as AmountText), difference.isPositive()),
        };
      }),
    );
  }
  const columns: Column<Compared>[] = [
    { key: "label", header: t("what"), cell: (row) => row.label },
    { key: "then", header: t("inBackup"), align: "end", cell: (row) => row.then },
    { key: "now", header: t("now"), align: "end", cell: (row) => row.now },
    { key: "since", header: t("since"), align: "end", cell: (row) => row.since },
  ];
  return (
    <Card title={t("compare")}>
      <DataTable caption={t("compare")} columns={columns} rows={rows} rowKey={(row) => row.key} />
    </Card>
  );
}

function GoBack({ backup }: { backup: BackupDetail }) {
  const t = useTranslations("Backups");
  const errorText = useApiErrorText();
  const format = useFormatters();
  const router = useRouter();
  const ask = useAskRestore(backup.id);
  const id = useNewId();

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const reason = textOf(new FormData(event.currentTarget), "reason");
    ask.mutate({ id, reason }, { onSuccess: () => router.replace("/settings/backups") });
  }

  return (
    <Card title={t("goBack")}>
      <p className="mb-4 max-w-2xl text-sm text-muted">
        {t("goBackText", { time: format.dateTime(backup.startedAt) })}
      </p>
      <form onSubmit={submit} className="grid max-w-2xl gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
        <TextField
          label={t("why")}
          name="reason"
          minLength={5}
          maxLength={300}
          autoComplete="off"
          required
        />
        <Button type="submit" variant="danger" disabled={ask.isPending}>
          {t("ask")}
        </Button>
      </form>
      {ask.isError && (
        <div className="mt-4 max-w-2xl">
          <Alert>{errorText(ask.error)}</Alert>
        </div>
      )}
    </Card>
  );
}

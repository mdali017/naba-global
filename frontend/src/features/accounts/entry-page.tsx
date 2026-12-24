"use client";

import { useTranslations } from "next-intl";
import { AttachmentsCard } from "@/components/shared/attachments-card";
import { DataTable } from "@/components/shared/data-table";
import { ActionBar, DocumentActions } from "@/components/shared/document-actions";
import { DocumentStatusBadge } from "@/components/shared/document-status-badge";
import { Facts } from "@/components/shared/facts";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import { entriesApi, type EntryDetail, everydayTypes, useAccountName } from "./api";

export function EntryPage({ id }: { id: string }) {
  const t = useTranslations("Accounts");
  const documentT = useTranslations("Documents");
  const commonT = useTranslations("Common");
  const paymentsT = useTranslations("Payments");
  const { permissions } = useSession();
  const entry = entriesApi.useOne(id);
  const act = entriesApi.useAct(id);
  const { status, type, number } = entry.data ?? {};
  const isPending = status === "PENDING";
  const mayPost =
    permissions.includes("accounts.post") &&
    type !== undefined &&
    (everydayTypes.includes(type) || permissions.includes("accounts.approve"));

  return (
    <>
      <PageHeader
        title={number ?? t("entry")}
        meta={status && <DocumentStatusBadge status={status} />}
        actions={
          status && (
            <ActionBar>
              {isPending && permissions.includes("accounts.create") && (
                <ButtonLink variant="secondary" href={`/accounts/${id}/edit`}>
                  {commonT("edit")}
                </ButtonLink>
              )}
              <DocumentActions
                act={act}
                actions={[
                  isPending &&
                    permissions.includes("accounts.post") && {
                      path: "reject",
                      label: paymentsT("reject"),
                      text: t("rejectText"),
                      variant: "danger",
                      needsReason: true,
                    },
                  isPending &&
                    mayPost && {
                      path: "approve",
                      label: documentT("approve"),
                      text: t("approveText"),
                    },
                  status === "POSTED" &&
                    permissions.includes("accounts.reverse") && {
                      path: "reverse",
                      label: documentT("reverse"),
                      text: documentT("reverseText"),
                      variant: "danger",
                      needsReason: true,
                    },
                ]}
              />
            </ActionBar>
          )
        }
      />
      <QueryState query={entry}>{(data) => <Entry entry={data} />}</QueryState>
    </>
  );
}

function Entry({ entry }: { entry: EntryDetail }) {
  const t = useTranslations("Accounts");
  const typeT = useTranslations("EntryTypes");
  const documentT = useTranslations("Documents");
  const moneyT = useTranslations("Money");
  const format = useFormatters();
  const accountName = useAccountName();
  const mayAdd = useSession().permissions.includes("accounts.create");
  const shown = (amount: `${number}`) => (Number(amount) > 0 ? format.money(amount) : "–");

  return (
    <div className="space-y-4">
      <Card title={documentT("details")}>
        <Facts
          items={[
            [t("type"), typeT(entry.type)],
            [t("what"), entry.title],
            [documentT("date"), format.date(entry.date)],
            [t("amount"), format.money(entry.amount)],
            [moneyT("reference"), entry.reference],
            [documentT("note"), entry.note],
          ]}
        />
      </Card>
      <Card title={t("lines")}>
        <DataTable
          caption={t("lines")}
          columns={[
            { key: "account", header: t("account"), cell: (row) => accountName(row.account) },
            { key: "debit", header: t("debit"), align: "end", cell: (row) => shown(row.debit) },
            { key: "credit", header: t("credit"), align: "end", cell: (row) => shown(row.credit) },
          ]}
          rows={entry.lines}
          rowKey={(row) => row.id}
        />
      </Card>
      <AttachmentsCard path={`/accounts/entries/${entry.id}`} mayAdd={mayAdd} mayRemove={false} />
    </div>
  );
}

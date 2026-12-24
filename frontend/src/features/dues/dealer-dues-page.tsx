"use client";

import { useTranslations } from "next-intl";
import { type SubmitEvent, useState } from "react";
import { DataTable } from "@/components/shared/data-table";
import { ActionBar } from "@/components/shared/document-actions";
import { DocumentStatusBadge } from "@/components/shared/document-status-badge";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { StatCard } from "@/components/shared/stat-card";
import { TextLink } from "@/components/shared/text-link";
import { TwoLines } from "@/components/shared/two-lines";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FormActions, Modal } from "@/components/ui/modal";
import { SelectField } from "@/components/ui/select-field";
import { TextAreaField } from "@/components/ui/text-area-field";
import { TextField } from "@/components/ui/text-field";
import { useExecutives } from "@/features/dealers/api";
import { today } from "@/lib/dates";
import { optionalOf, textOf } from "@/lib/form";
import { useSession } from "@/lib/session-context";
import { useApiErrorText } from "@/lib/use-api-error-text";
import { useFormatters } from "@/lib/use-formatters";
import {
  type FollowUp,
  type Receivable,
  useAddFollowUp,
  useFinishFollowUp,
  useReceivable,
  useSettle,
} from "./api";

/** One dealer's money: what is open, what they have with us, and chasing it. */
export function DealerDuesPage({ id }: { id: string }) {
  const t = useTranslations("Dues");
  const paymentsT = useTranslations("Payments");
  const { permissions } = useSession();
  const account = useReceivable(id);
  const { dealer, advance = "0" } = account.data ?? {};

  return (
    <>
      <PageHeader
        title={dealer?.name ?? t("account")}
        actions={
          dealer && (
            <ActionBar>
              <ButtonLink variant="secondary" href={`/payments/dues/${id}/statement`}>
                {t("statement")}
              </ButtonLink>
              {Number(advance) > 0 && permissions.includes("payments.post") && (
                <ButtonLink variant="secondary" href={`/payments/refunds/new?dealer=${id}`}>
                  {t("giveBack")}
                </ButtonLink>
              )}
              {permissions.includes("payments.create") && (
                <ButtonLink href={`/payments/new?dealer=${id}`}>{paymentsT("add")}</ButtonLink>
              )}
            </ActionBar>
          )
        }
      />
      <QueryState query={account}>{(data) => <Account account={data} />}</QueryState>
    </>
  );
}

function Account({ account }: { account: Receivable }) {
  const t = useTranslations("Dues");
  const paymentsT = useTranslations("Payments");
  const documentT = useTranslations("Documents");
  const invoicesT = useTranslations("Invoices");
  const debtT = useTranslations("DebtTargets");
  const creditT = useTranslations("CreditSources");
  const usersT = useTranslations("Users");
  const errorText = useApiErrorText();
  const format = useFormatters();
  const { permissions } = useSession();
  const { dealer, debts, credits, waiting } = account;
  const settle = useSettle(dealer.id);
  const maySettle =
    permissions.includes("payments.post") && debts.length > 0 && credits.length > 0;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label={t("due")} value={format.money(account.due)} />
        <StatCard label={t("overdue")} value={format.money(account.overdue)} />
        <StatCard label={t("advance")} value={format.money(account.advance)} />
        <StatCard label={t("pendingCheques")} value={format.money(account.pendingCheques)} />
      </div>
      <Card title={t("openItems")}>
        <DataTable
          caption={t("openItems")}
          emptyText={t("nothingDue")}
          columns={[
            {
              key: "what",
              header: documentT("number"),
              cell: ({ target, targetId, number }) =>
                target === "INVOICE" && permissions.includes("invoices.view") ? (
                  <TextLink href={`/invoices/${targetId}`}>{number}</TextLink>
                ) : (
                  <TwoLines first={debtT(target)} second={number} />
                ),
            },
            {
              key: "due",
              header: invoicesT("dueDate"),
              cell: (row) => (
                <span className="inline-flex flex-wrap items-center justify-end gap-2">
                  {format.date(row.dueDate)}
                  {row.isOverdue && <Badge tone="danger">{t("overdue")}</Badge>}
                </span>
              ),
            },
            {
              key: "total",
              header: documentT("total"),
              align: "end",
              cell: (row) => format.money(row.total),
            },
            {
              key: "open",
              header: invoicesT("open"),
              align: "end",
              cell: (row) => format.money(row.open),
            },
          ]}
          rows={debts}
          rowKey={(row) => row.target + row.targetId}
        />
      </Card>
      {credits.length > 0 && (
        <Card title={t("advances")}>
          <DataTable
            caption={t("advances")}
            columns={[
              {
                key: "what",
                header: documentT("number"),
                cell: (row) => <TwoLines first={creditT(row.source)} second={row.number} />,
              },
              { key: "date", header: documentT("date"), cell: (row) => format.date(row.date) },
              {
                key: "total",
                header: documentT("total"),
                align: "end",
                cell: (row) => format.money(row.total),
              },
              {
                key: "open",
                header: t("notUsed"),
                align: "end",
                cell: (row) => format.money(row.open),
              },
            ]}
            rows={credits}
            rowKey={(row) => row.source + row.sourceId}
          />
          {maySettle && (
            <div className="mt-4 flex flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-muted">{t("settleText")}</p>
              <Button disabled={settle.isPending} onClick={() => settle.mutate(undefined)}>
                {t("settle")}
              </Button>
            </div>
          )}
          {settle.isError && <Alert>{errorText(settle.error)}</Alert>}
        </Card>
      )}
      {waiting.length > 0 && (
        <Card title={t("waiting")}>
          <DataTable
            caption={t("waiting")}
            columns={[
              {
                key: "number",
                header: documentT("number"),
                cell: (row) => <TextLink href={`/payments/${row.id}`}>{row.number}</TextLink>,
              },
              { key: "date", header: documentT("date"), cell: (row) => format.date(row.date) },
              {
                key: "status",
                header: usersT("status"),
                cell: (row) => <DocumentStatusBadge status={row.status} />,
              },
              {
                key: "amount",
                header: paymentsT("amount"),
                align: "end",
                cell: (row) => format.money(row.amount),
              },
            ]}
            rows={waiting}
            rowKey={(row) => row.id}
          />
        </Card>
      )}
      <FollowUps dealerId={dealer.id} rows={account.followUps} />
    </div>
  );
}

function FollowUps({ dealerId, rows }: { dealerId: string; rows: FollowUp[] }) {
  const t = useTranslations("Dues");
  const format = useFormatters();
  const errorText = useApiErrorText();
  const mayAdd = useSession().permissions.includes("payments.create");
  const finish = useFinishFollowUp();
  const [adding, setAdding] = useState(false);

  return (
    <Card title={t("followUps")}>
      {rows.length === 0 ? (
        <p className="text-sm text-muted">{t("noFollowUps")}</p>
      ) : (
        <ul className="divide-y divide-border">
          {rows.map(({ id, note, nextDate, assignee, doneAt }) => (
            <li key={id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
              <div className="min-w-0">
                <p className="font-medium wrap-anywhere">{note}</p>
                <p className="text-muted">
                  {[nextDate && t("on", { date: format.date(nextDate) }), assignee?.name]
                    .filter(Boolean)
                    .join(", ")}
                </p>
              </div>
              {doneAt ? (
                <Badge tone="success">{t("done")}</Badge>
              ) : (
                mayAdd && (
                  <Button
                    variant="secondary"
                    disabled={finish.isPending}
                    aria-label={t("finishNamed", { note })}
                    onClick={() => finish.mutate(id)}
                  >
                    {t("finish")}
                  </Button>
                )
              )}
            </li>
          ))}
        </ul>
      )}
      {finish.isError && <Alert>{errorText(finish.error)}</Alert>}
      {mayAdd && (
        <Button variant="secondary" className="mt-4" onClick={() => setAdding(true)}>
          {t("addFollowUp")}
        </Button>
      )}
      {adding && <FollowUpDialog dealerId={dealerId} onClose={() => setAdding(false)} />}
    </Card>
  );
}

function FollowUpDialog({ dealerId, onClose }: { dealerId: string; onClose: () => void }) {
  const t = useTranslations("Dues");
  const commonT = useTranslations("Common");
  const errorText = useApiErrorText();
  const { assignedOnly } = useSession();
  const { data: executives = [] } = useExecutives();
  const add = useAddFollowUp(dealerId);

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    add.mutate(
      {
        note: textOf(form, "note"),
        nextDate: optionalOf(form, "nextDate"),
        assignedTo: optionalOf(form, "assignedTo"),
      },
      { onSuccess: onClose },
    );
  }

  return (
    <Modal title={t("addFollowUp")} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <TextAreaField
          label={t("note")}
          hint={t("noteHint")}
          name="note"
          rows={3}
          minLength={3}
          maxLength={500}
          required
        />
        <TextField label={t("nextDate")} name="nextDate" type="date" min={today()} />
        {!assignedOnly && (
          <SelectField
            label={t("assignedTo")}
            name="assignedTo"
            options={[
              { value: "", label: t("me") },
              ...executives.map(({ id, name }) => ({ value: id, label: name })),
            ]}
          />
        )}
        {add.isError && <Alert>{errorText(add.error)}</Alert>}
        <FormActions>
          <Button variant="secondary" onClick={onClose}>
            {commonT("cancel")}
          </Button>
          <Button type="submit" disabled={add.isPending}>
            {commonT(add.isPending ? "saving" : "save")}
          </Button>
        </FormActions>
      </form>
    </Modal>
  );
}

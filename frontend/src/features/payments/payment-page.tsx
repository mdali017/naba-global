"use client";

import { useTranslations } from "next-intl";
import { AttachmentsCard } from "@/components/shared/attachments-card";
import { DataTable } from "@/components/shared/data-table";
import { ActionBar, DocumentActions } from "@/components/shared/document-actions";
import { DocumentStatusBadge } from "@/components/shared/document-status-badge";
import { Facts } from "@/components/shared/facts";
import { PageHeader } from "@/components/shared/page-header";
import { PrintButton } from "@/components/shared/print-button";
import { QueryState } from "@/components/shared/query-state";
import { ShareOutForm } from "@/components/shared/share-out-form";
import { TextLink } from "@/components/shared/text-link";
import { Button, ButtonLink } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { Card } from "@/components/ui/card";
import { TextField } from "@/components/ui/text-field";
import { useDebtText, useReceivable } from "@/features/dues/api";
import { today } from "@/lib/dates";
import { textOf } from "@/lib/form";
import { useSession } from "@/lib/session-context";
import { useApiErrorText } from "@/lib/use-api-error-text";
import { useFormatters } from "@/lib/use-formatters";
import { type PaymentDetail, paymentsApi } from "./api";

export function PaymentPage({ id }: { id: string }) {
  const t = useTranslations("Payments");
  const documentT = useTranslations("Documents");
  const commonT = useTranslations("Common");
  const { permissions } = useSession();
  const payment = paymentsApi.useOne(id);
  const act = paymentsApi.useAct(id);
  const mayPost = permissions.includes("payments.post");
  const mayReverse = permissions.includes("payments.reverse");
  const { status, method, number } = payment.data ?? {};
  const isCheque = method === "CHEQUE";

  return (
    <>
      <PageHeader
        title={number ?? t("payment")}
        meta={status && <DocumentStatusBadge status={status} />}
        actions={
          status && (
            <ActionBar>
              {status === "CLAIMED" && permissions.includes("payments.create") && (
                <ButtonLink variant="secondary" href={`/payments/${id}/edit`}>
                  {commonT("edit")}
                </ButtonLink>
              )}
              {(status === "POSTED" || status === "PENDING_CLEARANCE") && (
                <PrintButton
                  prints={[{ label: t("receipt"), path: `/payments/${id}/pdf`, name: number! }]}
                />
              )}
              <DocumentActions
                act={act}
                actions={[
                  status === "CLAIMED" &&
                    mayPost && {
                      path: "reject",
                      label: t("reject"),
                      text: t("rejectText"),
                      variant: "danger",
                      needsReason: true,
                    },
                  isCheque &&
                    ((status === "PENDING_CLEARANCE" && mayPost) ||
                      (status === "POSTED" && mayReverse)) && {
                      path: "bounce",
                      label: t("bounce"),
                      text: t(status === "POSTED" ? "bounceLateText" : "bounceText"),
                      variant: "danger",
                      needsReason: true,
                    },
                  status === "POSTED" &&
                    !isCheque &&
                    mayReverse && {
                      path: "reverse",
                      label: documentT("reverse"),
                      text: t("reverseText"),
                      variant: "danger",
                      needsReason: true,
                    },
                ]}
              />
            </ActionBar>
          )
        }
      />
      <QueryState query={payment}>{(data) => <Payment payment={data} />}</QueryState>
    </>
  );
}

function Payment({ payment }: { payment: PaymentDetail }) {
  const t = useTranslations("Payments");
  const moneyT = useTranslations("Money");
  const documentT = useTranslations("Documents");
  const salesT = useTranslations("Sales");
  const shareT = useTranslations("ShareOut");
  const methodT = useTranslations("PaymentMethods");
  const debtT = useTranslations("DebtTargets");
  const format = useFormatters();
  const { permissions } = useSession();
  const { id, status, dealer, advance, allocations, method } = payment;
  const mayPost = permissions.includes("payments.post");
  const mayCreate = permissions.includes("payments.create");
  const isCheque = method === "CHEQUE";

  return (
    <div className="space-y-4">
      <Card title={documentT("details")}>
        <Facts
          items={[
            [
              salesT("dealer"),
              <TextLink key="dealer" href={`/payments/dues/${dealer.id}`}>
                {`${dealer.name} (${dealer.code})`}
              </TextLink>,
            ],
            [documentT("date"), format.date(payment.date)],
            [t("amount"), format.money(payment.amount)],
            [moneyT("method"), methodT(method)],
            [t("account"), payment.account.name],
            [moneyT(isCheque ? "chequeNumber" : "reference"), payment.reference],
            [t("chequeDate"), payment.chequeDate && format.date(payment.chequeDate)],
            [t("bankName"), payment.bankName],
            [t("collector"), payment.collector?.name],
            [
              t("clearedOn"),
              isCheque && status === "POSTED" && payment.postedOn && format.date(payment.postedOn),
            ],
            [shareT("advance"), Number(advance) > 0 && format.money(advance)],
            [documentT("note"), payment.note],
          ]}
        />
      </Card>
      {status === "CLAIMED" && !mayPost && (
        <p className="text-sm text-muted">{t("waitsForAccounts")}</p>
      )}
      {status === "CLAIMED" && mayPost && isCheque && <AcceptCheque id={id} />}
      {mayPost &&
        ((status === "CLAIMED" && !isCheque) || status === "PENDING_CLEARANCE") && (
          <Receive payment={payment} />
        )}
      {allocations.length > 0 && (
        <Card title={t("settled")}>
          <DataTable
            caption={t("settled")}
            columns={[
              {
                key: "what",
                header: t("usedFor"),
                cell: ({ target, targetId, number }) =>
                  target === "INVOICE" && permissions.includes("invoices.view") ? (
                    <TextLink href={`/invoices/${targetId}`}>{number}</TextLink>
                  ) : (
                    (number ?? debtT(target))
                  ),
              },
              { key: "date", header: documentT("date"), cell: (row) => format.date(row.date) },
              {
                key: "amount",
                header: t("amount"),
                align: "end",
                cell: (row) => format.money(row.amount),
              },
            ]}
            rows={allocations}
            rowKey={(row) => row.id}
          />
        </Card>
      )}
      <AttachmentsCard
        path={`/payments/${id}`}
        mayAdd={mayCreate}
        // Evidence of money that was checked stays.
        mayRemove={false}
      />
    </div>
  );
}

/** A cheque is only noted here. It counts when the bank has paid it. */
function AcceptCheque({ id }: { id: string }) {
  const t = useTranslations("Payments");
  const errorText = useApiErrorText();
  const act = paymentsApi.useAct(id);
  return (
    <Card title={t("cheque")}>
      <p className="max-w-2xl text-sm">{t("acceptText")}</p>
      {act.isError && (
        <div className="mt-4">
          <Alert>{errorText(act.error)}</Alert>
        </div>
      )}
      <div className="mt-4 flex flex-col sm:flex-row sm:justify-end">
        <Button disabled={act.isPending} onClick={() => act.mutate({ path: "post" })}>
          {t("accept")}
        </Button>
      </div>
    </Card>
  );
}

/** Shows which invoices the money will settle before it is booked. */
function Receive({ payment }: { payment: PaymentDetail }) {
  const t = useTranslations("Payments");
  const account = useReceivable(payment.dealer.id);
  const debtText = useDebtText();
  const act = paymentsApi.useAct(payment.id);
  const isCheque = payment.status === "PENDING_CLEARANCE";

  return (
    <Card title={t(isCheque ? "chequeCleared" : "whatItSettles")}>
      <QueryState query={account}>
        {({ debts }) => (
          <ShareOutForm
            items={debts.map((debt) => ({
              ...debtText(debt),
              key: debt.target + debt.targetId,
              open: debt.open,
              target: { target: debt.target, targetId: debt.targetId },
            }))}
            available={payment.amount}
            usedLabel={t("forInvoices")}
            label={t(isCheque ? "clear" : "post")}
            mayBeNothing
            action={act}
            onSubmit={(allocations, form) =>
              act.mutate({
                path: isCheque ? "clear" : "post",
                body: { allocations, ...(isCheque && { date: textOf(form, "date") }) },
              })
            }
          >
            {isCheque && (
              <TextField
                label={t("clearedOn")}
                name="date"
                type="date"
                min={payment.date}
                max={today()}
                defaultValue={today()}
                required
                className="max-w-md"
              />
            )}
          </ShareOutForm>
        )}
      </QueryState>
    </Card>
  );
}

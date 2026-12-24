"use client";

import { useTranslations } from "next-intl";
import { AttachmentsCard } from "@/components/shared/attachments-card";
import { ActionBar, DocumentActions } from "@/components/shared/document-actions";
import { DocumentStatusBadge } from "@/components/shared/document-status-badge";
import { Facts } from "@/components/shared/facts";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { TextLink } from "@/components/shared/text-link";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import { refundsApi } from "./api";

export function RefundPage({ id }: { id: string }) {
  const t = useTranslations("Refunds");
  const paymentsT = useTranslations("Payments");
  const moneyT = useTranslations("Money");
  const suppliersT = useTranslations("SupplierPayments");
  const documentT = useTranslations("Documents");
  const salesT = useTranslations("Sales");
  const methodT = useTranslations("PaymentMethods");
  const commonT = useTranslations("Common");
  const format = useFormatters();
  const { permissions } = useSession();
  const refund = refundsApi.useOne(id);
  const act = refundsApi.useAct(id);
  const mayPost = permissions.includes("payments.post");
  const { status, number } = refund.data ?? {};

  return (
    <>
      <PageHeader
        title={number ?? t("refund")}
        meta={status && <DocumentStatusBadge status={status} />}
        actions={
          status && (
            <ActionBar>
              {status === "DRAFT" && mayPost && (
                <ButtonLink variant="secondary" href={`/payments/refunds/${id}/edit`}>
                  {commonT("edit")}
                </ButtonLink>
              )}
              <DocumentActions
                act={act}
                actions={[
                  status === "DRAFT" &&
                    mayPost && {
                      path: "cancel",
                      label: documentT("cancelDraft"),
                      text: documentT("cancelDraftText"),
                      variant: "danger",
                    },
                  status === "DRAFT" &&
                    mayPost && { path: "post", label: t("post"), text: t("postText") },
                  status === "POSTED" &&
                    permissions.includes("payments.reverse") && {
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
      <QueryState query={refund}>
        {(data) => (
          <div className="space-y-4">
            <Card title={documentT("details")}>
              <Facts
                items={[
                  [
                    salesT("dealer"),
                    <TextLink key="dealer" href={`/payments/dues/${data.dealer.id}`}>
                      {`${data.dealer.name} (${data.dealer.code})`}
                    </TextLink>,
                  ],
                  [documentT("date"), format.date(data.date)],
                  [paymentsT("amount"), format.money(data.amount)],
                  [moneyT("method"), methodT(data.method)],
                  [suppliersT("account"), data.account.name],
                  [
                    moneyT(data.method === "CHEQUE" ? "chequeNumber" : "reference"),
                    data.reference,
                  ],
                  [documentT("reason"), data.reason],
                ]}
              />
            </Card>
            <AttachmentsCard
              path={`/refunds/${id}`}
              mayAdd={mayPost}
              mayRemove={mayPost && data.status === "DRAFT"}
            />
          </div>
        )}
      </QueryState>
    </>
  );
}

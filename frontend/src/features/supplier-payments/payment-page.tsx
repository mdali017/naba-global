"use client";

import { useTranslations } from "next-intl";
import { AttachmentsCard } from "@/components/shared/attachments-card";
import { DataTable } from "@/components/shared/data-table";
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
import { AllocationForm } from "./allocation-form";
import { type SupplierPaymentDetail, supplierPaymentsApi } from "./api";

export function PaymentPage({ id }: { id: string }) {
  const t = useTranslations("SupplierPayments");
  const documentT = useTranslations("Documents");
  const commonT = useTranslations("Common");
  const { permissions } = useSession();
  const payment = supplierPaymentsApi.useOne(id);
  const act = supplierPaymentsApi.useAct(id);
  const mayCreate = permissions.includes("supplierPayments.create");
  const status = payment.data?.status;

  return (
    <>
      <PageHeader
        title={payment.data?.number ?? t("payment")}
        meta={status && <DocumentStatusBadge status={status} />}
        actions={
          status && (
            <ActionBar>
              {status === "DRAFT" && mayCreate && (
                <ButtonLink variant="secondary" href={`/supplier-payments/${id}/edit`}>
                  {commonT("edit")}
                </ButtonLink>
              )}
              <DocumentActions
                act={act}
                actions={[
                  status === "DRAFT" &&
                    mayCreate && {
                      path: "cancel",
                      label: documentT("cancelDraft"),
                      text: documentT("cancelDraftText"),
                      variant: "danger",
                    },
                  status === "POSTED" &&
                    permissions.includes("supplierPayments.reverse") && {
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

function Payment({ payment }: { payment: SupplierPaymentDetail }) {
  const t = useTranslations("SupplierPayments");
  const documentT = useTranslations("Documents");
  const methodT = useTranslations("PaymentMethods");
  const billsT = useTranslations("SupplierBills");
  const openingT = useTranslations("Opening");
  const format = useFormatters();
  const { permissions } = useSession();
  const { id, status, supplier, amount, advance, allocations, method } = payment;
  const mayPost = permissions.includes("supplierPayments.post");
  const mayCreate = permissions.includes("supplierPayments.create");

  return (
    <div className="space-y-4">
      <Card title={documentT("details")}>
        <Facts
          items={[
            [documentT("supplier"), supplier.name],
            [documentT("date"), format.date(payment.date)],
            [t("amount"), format.money(amount)],
            [t("method"), methodT(method)],
            [t("account"), payment.account.name],
            [t(method === "CHEQUE" ? "chequeNumber" : "reference"), payment.reference],
            [t("advance"), status === "POSTED" && Number(advance) > 0 && format.money(advance)],
            [documentT("note"), payment.note],
          ]}
        />
      </Card>
      {status === "DRAFT" && mayPost && (
        <Card title={t("whatItPays")}>
          <AllocationForm
            paymentId={id}
            supplierId={supplier.id}
            available={amount}
            path="post"
            label={t("post")}
          />
        </Card>
      )}
      {allocations.length > 0 && (
        <Card title={t("paidBills")}>
          <DataTable
            caption={t("paidBills")}
            columns={[
              {
                key: "bill",
                header: billsT("bill"),
                cell: ({ bill }) =>
                  bill ? (
                    <TextLink href={`/supplier-bills/${bill.id}`}>{bill.number}</TextLink>
                  ) : (
                    openingT("title")
                  ),
              },
              {
                key: "invoice",
                header: billsT("invoiceNumber"),
                cell: ({ bill }) => bill?.invoiceNumber ?? "–",
              },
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
      {status === "POSTED" && mayPost && Number(advance) > 0 && (
        <Card title={t("useAdvance")}>
          <AllocationForm
            paymentId={id}
            supplierId={supplier.id}
            available={advance}
            path="use-advance"
            label={t("useAdvance")}
          />
        </Card>
      )}
      <AttachmentsCard
        path={`/supplier-payments/${id}`}
        mayAdd={mayCreate}
        mayRemove={mayCreate && status === "DRAFT"}
      />
    </div>
  );
}

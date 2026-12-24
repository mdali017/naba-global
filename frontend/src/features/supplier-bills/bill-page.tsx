"use client";

import { useTranslations } from "next-intl";
import { AttachmentsCard } from "@/components/shared/attachments-card";
import { DataTable } from "@/components/shared/data-table";
import { ActionBar, DocumentActions } from "@/components/shared/document-actions";
import { DocumentStatusBadge } from "@/components/shared/document-status-badge";
import { Facts } from "@/components/shared/facts";
import { OpenLink } from "@/components/shared/open-link";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { StatCard } from "@/components/shared/stat-card";
import { TwoLines } from "@/components/shared/two-lines";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import { type SupplierBillDetail, supplierBillsApi } from "./api";

export function BillPage({ id }: { id: string }) {
  const t = useTranslations("SupplierBills");
  const bill = supplierBillsApi.useOne(id);
  return (
    <>
      <PageHeader
        title={bill.data?.number ?? t("bill")}
        meta={
          bill.data && (
            <>
              <DocumentStatusBadge status={bill.data.status} />
              {bill.data.overdue && <Badge tone="danger">{t("overdue")}</Badge>}
            </>
          )
        }
        actions={bill.data && <Actions bill={bill.data} />}
      />
      <QueryState query={bill}>{(data) => <Bill bill={data} />}</QueryState>
    </>
  );
}

function Actions({ bill }: { bill: SupplierBillDetail }) {
  const t = useTranslations("SupplierBills");
  const documentT = useTranslations("Documents");
  const commonT = useTranslations("Common");
  const { permissions } = useSession();
  const act = supplierBillsApi.useAct(bill.id);
  const { id, status, paid, returned, open, supplier } = bill;
  const may = (permission: string) => permissions.includes(permission);
  const isDraft = status === "DRAFT";
  const isUntouched = Number(paid) === 0 && Number(returned) === 0;

  return (
    <ActionBar>
      {isDraft && may("supplierBills.create") && (
        <ButtonLink variant="secondary" href={`/supplier-bills/${id}/edit`}>
          {commonT("edit")}
        </ButtonLink>
      )}
      <DocumentActions
        act={act}
        actions={[
          isDraft &&
            may("supplierBills.create") && {
              path: "cancel",
              label: documentT("cancelDraft"),
              text: documentT("cancelDraftText"),
              variant: "danger",
            },
          status === "POSTED" &&
            isUntouched &&
            may("supplierBills.reverse") && {
              path: "reverse",
              label: documentT("reverse"),
              text: t("reverseText"),
              variant: "danger",
              needsReason: true,
            },
          isDraft &&
            may("supplierBills.post") && {
              path: "post",
              label: documentT("post"),
              text: t("postText"),
            },
        ]}
      />
      {Number(open) > 0 && may("supplierPayments.create") && (
        <ButtonLink href={`/supplier-payments/new?supplier=${supplier.id}&amount=${open}`}>
          {t("pay")}
        </ButtonLink>
      )}
    </ActionBar>
  );
}

function Bill({ bill }: { bill: SupplierBillDetail }) {
  const t = useTranslations("SupplierBills");
  const documentT = useTranslations("Documents");
  const usersT = useTranslations("Users");
  const navT = useTranslations("Nav");
  const methodT = useTranslations("PaymentMethods");
  const receiptsT = useTranslations("GoodsReceipts");
  const format = useFormatters();
  const { permissions } = useSession();
  const { status, receipts, payments } = bill;

  return (
    <div className="space-y-4">
      {status === "POSTED" && (
        <div className="grid grid-cols-1 gap-4 min-[22.5rem]:grid-cols-2 xl:grid-cols-4">
          <StatCard label={documentT("total")} value={format.money(bill.total)} />
          <StatCard label={t("paid")} value={format.money(bill.paid)} />
          <StatCard label={receiptsT("returned")} value={format.money(bill.returned)} />
          <StatCard label={t("open")} value={format.money(bill.open)} />
        </div>
      )}
      <Card title={documentT("details")}>
        <Facts
          items={[
            [documentT("supplier"), bill.supplier.name],
            [t("invoiceNumber"), bill.invoiceNumber],
            [documentT("date"), format.date(bill.date)],
            [t("dueDate"), format.date(bill.dueDate)],
            [t("netAmount"), format.money(bill.netAmount)],
            [t("taxAmount"), format.money(bill.taxAmount)],
            [documentT("total"), format.money(bill.total)],
            [t("goodsValue"), format.money(bill.receiptsValue)],
            [documentT("note"), bill.note],
          ]}
        />
      </Card>
      {receipts.length > 0 && (
        <Card title={t("receipts")}>
          <DataTable
            caption={t("receipts")}
            columns={[
              {
                key: "number",
                header: documentT("number"),
                cell: (row) => <TwoLines first={row.number} second={row.challanNumber} />,
              },
              { key: "order", header: receiptsT("order"), cell: (row) => row.order.number },
              { key: "date", header: documentT("date"), cell: (row) => format.date(row.date) },
              {
                key: "value",
                header: documentT("value"),
                align: "end",
                cell: (row) => format.money(row.value),
              },
              {
                key: "actions",
                header: usersT("actions"),
                align: "end",
                cell: (row) => <OpenLink href={`/goods-receipts/${row.id}`} name={row.number} />,
              },
            ]}
            rows={receipts}
            rowKey={(row) => row.id}
          />
        </Card>
      )}
      {payments.length > 0 && (
        <Card title={navT("supplierPayments")}>
          <DataTable
            caption={navT("supplierPayments")}
            columns={[
              { key: "number", header: documentT("number"), cell: (row) => row.number },
              { key: "date", header: documentT("date"), cell: (row) => format.date(row.date) },
              { key: "method", header: t("method"), cell: (row) => methodT(row.method) },
              {
                key: "amount",
                header: t("paid"),
                align: "end",
                cell: (row) => format.money(row.amount),
              },
              {
                key: "actions",
                header: usersT("actions"),
                align: "end",
                cell: (row) => <OpenLink href={`/supplier-payments/${row.id}`} name={row.number} />,
              },
            ]}
            rows={payments}
            rowKey={(row) => row.key}
          />
        </Card>
      )}
      <AttachmentsCard
        path={`/supplier-bills/${bill.id}`}
        mayAdd={permissions.includes("supplierBills.create")}
        mayRemove={permissions.includes("supplierBills.create") && status === "DRAFT"}
      />
    </div>
  );
}

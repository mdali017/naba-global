"use client";

import { useTranslations } from "next-intl";
import { AttachmentsCard } from "@/components/shared/attachments-card";
import { type Column, DataTable } from "@/components/shared/data-table";
import { ActionBar, DocumentActions } from "@/components/shared/document-actions";
import { DocumentStatusBadge } from "@/components/shared/document-status-badge";
import { Facts } from "@/components/shared/facts";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { TextLink } from "@/components/shared/text-link";
import { TwoLines } from "@/components/shared/two-lines";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import { type AdjustmentDetail, type AdjustmentLine, adjustmentsApi } from "./api";

export function AdjustmentPage({ id }: { id: string }) {
  const t = useTranslations("Inventory");
  const documentT = useTranslations("Documents");
  const commonT = useTranslations("Common");
  const { permissions } = useSession();
  const adjustment = adjustmentsApi.useOne(id);
  const act = adjustmentsApi.useAct(id);
  const mayCreate = permissions.includes("inventory.create");
  const mayApprove = permissions.includes("inventory.approve");
  const status = adjustment.data?.status;

  return (
    <>
      <PageHeader
        title={adjustment.data?.number ?? t("adjustment")}
        meta={status && <DocumentStatusBadge status={status} />}
        actions={
          status && (
            <ActionBar>
              {status === "DRAFT" && mayCreate && (
                <ButtonLink variant="secondary" href={`/inventory/adjustments/${id}/edit`}>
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
                    mayApprove && {
                      path: "reverse",
                      label: documentT("reverse"),
                      text: documentT("reverseText"),
                      variant: "danger",
                      needsReason: true,
                    },
                  status === "PENDING" &&
                    mayApprove && {
                      path: "send-back",
                      label: documentT("sendBack"),
                      text: documentT("sendBackText"),
                      variant: "secondary",
                      needsReason: true,
                    },
                  status === "PENDING" &&
                    mayApprove && {
                      path: "approve",
                      label: documentT("approve"),
                      text: t("approveText"),
                    },
                  status === "DRAFT" &&
                    mayCreate && {
                      path: "submit",
                      label: documentT("submit"),
                      text: documentT("submitText"),
                    },
                ]}
              />
            </ActionBar>
          )
        }
      />
      <QueryState query={adjustment}>{(data) => <Details adjustment={data} />}</QueryState>
    </>
  );
}

function Details({ adjustment }: { adjustment: AdjustmentDetail }) {
  const t = useTranslations("Inventory");
  const typeT = useTranslations("AdjustmentTypes");
  const documentT = useTranslations("Documents");
  const format = useFormatters();
  const { permissions } = useSession();
  const { id, type, status, value, lines } = adjustment;
  const isPosted = status === "POSTED" || status === "REVERSED";
  const amount = (line: AdjustmentLine, quantity: AdjustmentLine["quantity"]) =>
    `${format.number(quantity)} ${line.item.unit.name}`;

  const columns: Column<AdjustmentLine>[] = [
    {
      key: "item",
      header: documentT("item"),
      cell: ({ item }) => (
        <TwoLines
          first={<TextLink href={`/inventory/${item.id}`}>{item.name}</TextLink>}
          second={item.sku}
        />
      ),
    },
  ];
  if (type === "COUNT") {
    columns.push({
      key: "system",
      header: t("systemQuantity"),
      align: "end",
      cell: (line) => format.number(line.systemQuantity ?? 0),
    });
  }
  columns.push({
    key: "quantity",
    header: t(`quantity.${type}`),
    align: "end",
    cell: (line) => amount(line, line.quantity),
  });
  if (type === "COUNT") {
    columns.push({
      key: "difference",
      header: t("difference"),
      align: "end",
      cell: (line) => {
        const difference = line.difference ?? "0";
        return `${Number(difference) > 0 ? "+" : ""}${format.number(difference)}`;
      },
    });
  }
  if (type === "OPENING" && value) {
    columns.push({
      key: "cost",
      header: t("unitCost"),
      align: "end",
      cell: (line) => line.unitCost && format.money(line.unitCost),
    });
  }
  if (isPosted && value) {
    columns.push({
      key: "value",
      header: t("value"),
      align: "end",
      cell: (line) => format.money(line.value!),
    });
  }

  return (
    <div className="space-y-4">
      <Card title={documentT("details")}>
        <Facts
          items={[
            [t("adjustmentType"), typeT(type)],
            [documentT("date"), format.date(adjustment.date)],
            [documentT("reason"), adjustment.reason],
            [t("value"), isPosted && value && format.money(value)],
          ]}
        />
      </Card>
      <Card title={documentT("items")}>
        <DataTable
          caption={documentT("items")}
          columns={columns}
          rows={lines}
          rowKey={(line) => line.id}
        />
        {type === "COUNT" && !isPosted && (
          <p className="mt-4 text-sm text-muted">{t("differenceHint")}</p>
        )}
      </Card>
      <AttachmentsCard
        path={`/inventory/adjustments/${id}`}
        mayAdd={permissions.includes("inventory.create")}
        mayRemove={permissions.includes("inventory.create") && status === "DRAFT"}
      />
    </div>
  );
}

"use client";

import { useTranslations } from "next-intl";
import { type SubmitEvent, useState } from "react";
import { AttachmentsCard } from "@/components/shared/attachments-card";
import { type Column, DataTable } from "@/components/shared/data-table";
import { ActionBar, DocumentActions } from "@/components/shared/document-actions";
import { DocumentStatusBadge } from "@/components/shared/document-status-badge";
import { Facts } from "@/components/shared/facts";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { TextLink } from "@/components/shared/text-link";
import { TwoLines } from "@/components/shared/two-lines";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FormActions, Modal } from "@/components/ui/modal";
import { Totals } from "@/features/purchase-orders/order-form";
import { Decimal, moneyText, sum } from "@/lib/math";
import { useSession } from "@/lib/session-context";
import { useApiErrorText } from "@/lib/use-api-error-text";
import { useFormatters } from "@/lib/use-formatters";
import { type ProductionDetail, type ProductionLine, productionApi } from "./api";
import { CostFields, readCosts } from "./production-form";

export function ProductionPage({ id }: { id: string }) {
  const t = useTranslations("Production");
  const documentT = useTranslations("Documents");
  const commonT = useTranslations("Common");
  const { permissions } = useSession();
  const production = productionApi.useOne(id);
  const act = productionApi.useAct(id);
  const mayCreate = permissions.includes("production.create");
  const mayApprove = permissions.includes("production.approve");
  const status = production.data?.status;

  return (
    <>
      <PageHeader
        title={production.data?.number ?? t("production")}
        meta={status && <DocumentStatusBadge status={status} />}
        actions={
          status && (
            <ActionBar>
              {status === "DRAFT" && mayCreate && (
                <ButtonLink variant="secondary" href={`/production/${id}/edit`}>
                  {commonT("edit")}
                </ButtonLink>
              )}
              {status === "PENDING" && mayCreate && permissions.includes("cost.view") && (
                <CostsButton production={production.data!} />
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
                    permissions.includes("production.reverse") && {
                      path: "reverse",
                      label: documentT("reverse"),
                      text: t("reverseText"),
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
      <QueryState query={production}>{(data) => <Details production={data} />}</QueryState>
    </>
  );
}

/** The factory enters quantities only, so whoever approves adds what it cost. */
function CostsButton({ production }: { production: ProductionDetail }) {
  const t = useTranslations("Production");
  const commonT = useTranslations("Common");
  const errorText = useApiErrorText();
  const act = productionApi.useAct(production.id);
  const [open, setOpen] = useState(false);

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = readCosts(new FormData(event.currentTarget));
    act.mutate({ path: "costs", body }, { onSuccess: () => setOpen(false) });
  }

  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        {t("enterCosts")}
      </Button>
      {open && (
        <Modal title={t("otherCosts")} onClose={() => setOpen(false)}>
          <form onSubmit={submit} className="space-y-4">
            <CostFields costs={production.costs} />
            {act.isError && <Alert>{errorText(act.error)}</Alert>}
            <FormActions>
              <Button variant="secondary" onClick={() => setOpen(false)}>
                {commonT("cancel")}
              </Button>
              <Button type="submit" disabled={act.isPending}>
                {commonT(act.isPending ? "saving" : "save")}
              </Button>
            </FormActions>
          </form>
        </Modal>
      )}
    </>
  );
}

function Details({ production }: { production: ProductionDetail }) {
  const t = useTranslations("Production");
  const documentT = useTranslations("Documents");
  const typeT = useTranslations("ItemTypes");
  const format = useFormatters();
  const { permissions } = useSession();
  const { id, status, outputItem, lines, costs } = production;
  const isOpen = status === "DRAFT" || status === "PENDING";
  const unit = outputItem.unit.name;
  const quantity = (value: ProductionDetail["goodQuantity"]) => `${format.number(value)} ${unit}`;

  const columns: Column<ProductionLine>[] = [
    {
      key: "item",
      header: documentT("item"),
      cell: ({ item }) => <TwoLines first={item.name} second={item.sku} />,
    },
    { key: "type", header: t("type"), cell: ({ item }) => typeT(item.type) },
    {
      key: "used",
      header: t("used"),
      align: "end",
      cell: (line) => `${format.number(line.quantity)} ${line.unit.name}`,
    },
    {
      key: "wasted",
      header: t("wasted"),
      align: "end",
      cell: (line) => format.number(line.wasted),
    },
  ];
  if (isOpen) {
    columns.push({
      key: "available",
      header: t("available"),
      align: "end",
      cell: (line) => (
        <TwoLines
          first={`${format.number(line.available ?? 0)} ${line.item.unit.name}`}
          second={line.isShort && <Badge tone="danger">{t("short")}</Badge>}
        />
      ),
    });
  }
  if (costs) {
    columns.push({
      key: "value",
      header: t(isOpen ? "estimated" : "cost"),
      align: "end",
      cell: (line) => format.money(line.value!),
    });
  }

  return (
    <div className="space-y-4">
      <Card title={t("output")}>
        <Facts
          items={[
            [
              t("product"),
              <TextLink key="output" href={`/inventory/${outputItem.id}`}>
                {outputItem.name}
              </TextLink>,
            ],
            [documentT("date"), format.date(production.date)],
            [t("goodQuantity"), quantity(production.goodQuantity)],
            [
              t("plannedQuantity"),
              Number(production.plannedQuantity) > 0 && quantity(production.plannedQuantity),
            ],
            [
              t("damagedQuantity"),
              Number(production.damagedQuantity) > 0 && quantity(production.damagedQuantity),
            ],
            [t("operator"), production.operator],
            [documentT("note"), production.note],
          ]}
        />
      </Card>
      <Card title={t("materials")}>
        <DataTable
          caption={t("materials")}
          columns={columns}
          rows={lines}
          rowKey={(line) => line.id}
        />
      </Card>
      {costs && <CostCard production={production} isOpen={isOpen} />}
      <AttachmentsCard
        path={`/production/${id}`}
        mayAdd={permissions.includes("production.create")}
        mayRemove={permissions.includes("production.create") && status === "DRAFT"}
      />
    </div>
  );
}

/** How the cost of one unit comes about. Before posting it is an estimate at today's average. */
function CostCard({ production, isOpen }: { production: ProductionDetail; isOpen: boolean }) {
  const t = useTranslations("Production");
  const format = useFormatters();
  const costs = production.costs!;
  const materials = sum(production.lines.map((line) => line.value ?? 0));
  const total = materials
    .plus(costs.laborCost)
    .plus(costs.overheadCost)
    .minus(costs.scrapValue)
    .minus(costs.abnormalLoss);
  const perUnit = total.dividedBy(new Decimal(production.goodQuantity));

  return (
    <Card title={t(isOpen ? "estimatedCost" : "cost")}>
      <div className="max-w-md space-y-3">
        <Totals
          rows={[
            [t("materials"), format.money(moneyText(materials))],
            [`+ ${t("laborCost")}`, format.money(costs.laborCost)],
            [`+ ${t("overheadCost")}`, format.money(costs.overheadCost)],
            [`− ${t("scrapValue")}`, format.money(costs.scrapValue)],
            [`− ${t("abnormalLoss")}`, format.money(costs.abnormalLoss)],
          ]}
          total={[t("totalCost"), format.money(moneyText(total))]}
        />
        <p className="flex justify-between gap-4 text-sm font-semibold">
          <span>{t("unitCost")}</span>
          <span className="numeric">{format.money(moneyText(perUnit))}</span>
        </p>
      </div>
    </Card>
  );
}

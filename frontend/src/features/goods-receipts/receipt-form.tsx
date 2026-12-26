"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { RecordForm } from "@/components/shared/record-form";
import { AmountField } from "@/components/ui/amount-field";
import { Card } from "@/components/ui/card";
import { SelectField } from "@/components/ui/select-field";
import { TextAreaField } from "@/components/ui/text-area-field";
import { TextField } from "@/components/ui/text-field";
import { type PurchaseOrderDetail, purchaseOrdersApi } from "@/features/purchase-orders/api";
import { today } from "@/lib/dates";
import { amountOf, optionalOf, textOf, trimAmount } from "@/lib/form";
import { useNewId } from "@/lib/new-id";
import { useFormatters } from "@/lib/use-formatters";
import { type GoodsReceiptDetail, goodsReceiptsApi, type ReceiptInput } from "./api";

const openOrders = new URLSearchParams({ open: "true" });

export function NewReceiptPage() {
  const t = useTranslations("GoodsReceipts");
  const [orderId, setOrderId] = useState(useSearchParams().get("order") ?? "");
  const orders = purchaseOrdersApi.useList(openOrders);

  return (
    <>
      <PageHeader title={t("add")} />
      <div className="space-y-4">
        <Card title={t("order")}>
          <QueryState query={orders}>
            {({ rows }) => (
              <SelectField
                label={t("chooseOrder")}
                hint={rows.length === 0 ? t("noOrders") : undefined}
                value={orderId}
                onChange={(event) => setOrderId(event.target.value)}
                options={[
                  { value: "", label: "–" },
                  ...rows.map(({ id, number, supplier }) => ({
                    value: id,
                    label: `${number}, ${supplier.name}`,
                  })),
                ]}
                className="max-w-xl"
              />
            )}
          </QueryState>
        </Card>
        {orderId && <ReceiptForOrder key={orderId} orderId={orderId} />}
      </div>
    </>
  );
}

function ReceiptForOrder({ orderId }: { orderId: string }) {
  const router = useRouter();
  const id = useNewId();
  const order = purchaseOrdersApi.useOne(orderId);
  const create = goodsReceiptsApi.useCreate();
  return (
    <QueryState query={order}>
      {(data) => (
        <ReceiptForm
          order={data}
          backHref="/goods-receipts"
          save={create}
          onSave={(input) =>
            create.mutate(
              { ...input, id, orderId },
              { onSuccess: () => router.replace(`/goods-receipts/${id}`) },
            )
          }
        />
      )}
    </QueryState>
  );
}

export function EditReceiptPage({ id }: { id: string }) {
  const t = useTranslations("Documents");
  const receipt = goodsReceiptsApi.useOne(id);
  return (
    <>
      <PageHeader title={t("editNumber", { number: receipt.data?.number ?? "" })} />
      <QueryState query={receipt}>{(data) => <EditReceipt receipt={data} />}</QueryState>
    </>
  );
}

function EditReceipt({ receipt }: { receipt: GoodsReceiptDetail }) {
  const router = useRouter();
  const order = purchaseOrdersApi.useOne(receipt.order.id);
  const update = goodsReceiptsApi.useUpdate(receipt.id);
  const href = `/goods-receipts/${receipt.id}`;
  return (
    <QueryState query={order}>
      {(data) => (
        <ReceiptForm
          order={data}
          receipt={receipt}
          backHref={href}
          save={update}
          onSave={(input) => update.mutate(input, { onSuccess: () => router.replace(href) })}
        />
      )}
    </QueryState>
  );
}

type ReceiptFormProps = {
  order: PurchaseOrderDetail;
  receipt?: GoodsReceiptDetail;
  backHref: string;
  save: { isPending: boolean; error: Error | null };
  onSave: (input: ReceiptInput) => void;
};

function ReceiptForm({ order, receipt, backHref, save, onSave }: ReceiptFormProps) {
  const t = useTranslations("GoodsReceipts");
  const documentT = useTranslations("Documents");
  const format = useFormatters();
  // What is still to come. A line that is complete is only shown when this receipt has it.
  const lines = order.lines.filter(
    (line) =>
      Number(line.remaining) > 0 || receipt?.lines.some((saved) => saved.orderLineId === line.id),
  );

  function submit(form: FormData) {
    onSave({
      date: textOf(form, "date"),
      challanNumber: optionalOf(form, "challanNumber"),
      note: optionalOf(form, "note"),
      lines: lines
        .map(({ id }) => ({
          orderLineId: id,
          accepted: amountOf(form, `accepted-${id}`),
          damaged: amountOf(form, `damaged-${id}`),
          rejected: amountOf(form, `rejected-${id}`),
        }))
        .filter((line) => Number(line.accepted) + Number(line.damaged) + Number(line.rejected) > 0),
    });
  }

  return (
    <RecordForm listHref={backHref} editable save={save} onSave={submit}>
      <Card title={documentT("details")}>
        <div className="grid gap-4 md:grid-cols-2">
          <TextField
            label={documentT("date")}
            name="date"
            type="date"
            max={today()}
            defaultValue={receipt?.date ?? today()}
            required
          />
          <TextField
            label={t("challanNumber")}
            hint={t("challanHint")}
            name="challanNumber"
            maxLength={60}
            autoComplete="off"
            defaultValue={receipt?.challanNumber ?? ""}
          />
          <TextAreaField
            label={documentT("note")}
            name="note"
            rows={2}
            maxLength={1000}
            defaultValue={receipt?.note ?? ""}
            className="md:col-span-2"
          />
        </div>
      </Card>
      <Card title={documentT("items")}>
        <p className="mb-4 max-w-2xl text-sm text-muted">{t("linesHint")}</p>
        <div className="space-y-3">
          {lines.map(({ id, item, unit, remaining }) => {
            const saved = receipt?.lines.find((line) => line.orderLineId === id);
            const field = (name: "accepted" | "damaged" | "rejected", start: string) => (
              <AmountField
                label={t(name)}
                name={`${name}-${id}`}
                decimals={4}
                defaultValue={saved ? trimAmount(saved[name]) : start}
              />
            );
            return (
              <div
                key={id}
                role="group"
                aria-label={item.name}
                className="rounded-lg border border-border p-3"
              >
                <p className="font-medium">{item.name}</p>
                <p className="mb-3 text-sm text-muted">
                  {t("stillToCome", {
                    sku: item.sku,
                    quantity: `${format.number(remaining)} ${unit.name}`,
                  })}
                </p>
                <div className="grid gap-3 min-[22.5rem]:grid-cols-3">
                  {field("accepted", receipt ? "" : trimAmount(remaining))}
                  {field("damaged", "")}
                  {field("rejected", "")}
                </div>
              </div>
            );
          })}
        </div>
      </Card>
    </RecordForm>
  );
}

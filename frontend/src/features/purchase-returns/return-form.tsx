"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { MessagePage } from "@/components/shared/message-page";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { RecordForm } from "@/components/shared/record-form";
import { AmountField } from "@/components/ui/amount-field";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { TextField } from "@/components/ui/text-field";
import { type GoodsReceiptDetail, goodsReceiptsApi } from "@/features/goods-receipts/api";
import { today } from "@/lib/dates";
import { amountOf, textOf, trimAmount } from "@/lib/form";
import type { AmountText } from "@/lib/formatters";
import { Decimal } from "@/lib/math";
import { useNewId } from "@/lib/new-id";
import { useFormatters } from "@/lib/use-formatters";
import { type PurchaseReturnDetail, purchaseReturnsApi, type ReturnInput } from "./api";

export function NewReturnPage() {
  const t = useTranslations("GoodsReceipts");
  const receiptId = useSearchParams().get("receipt");
  return (
    <>
      <PageHeader title={t("addReturn")} />
      {receiptId ? (
        <NewReturn receiptId={receiptId} />
      ) : (
        <MessagePage
          title={t("addReturn")}
          text={t("returnsHint")}
          action={
            <ButtonLink variant="secondary" href="/goods-receipts">
              {t("receiptsTab")}
            </ButtonLink>
          }
        />
      )}
    </>
  );
}

function NewReturn({ receiptId }: { receiptId: string }) {
  const router = useRouter();
  const id = useNewId();
  const receipt = goodsReceiptsApi.useOne(receiptId);
  const create = purchaseReturnsApi.useCreate();
  return (
    <QueryState query={receipt}>
      {(data) => (
        <ReturnForm
          receipt={data}
          backHref={`/goods-receipts/${receiptId}`}
          save={create}
          onSave={(input) =>
            create.mutate(
              { ...input, id, receiptId },
              { onSuccess: () => router.replace(`/goods-receipts/returns/${id}`) },
            )
          }
        />
      )}
    </QueryState>
  );
}

export function EditReturnPage({ id }: { id: string }) {
  const t = useTranslations("Documents");
  const row = purchaseReturnsApi.useOne(id);
  return (
    <>
      <PageHeader title={t("editNumber", { number: row.data?.number ?? "" })} />
      <QueryState query={row}>{(data) => <EditReturn row={data} />}</QueryState>
    </>
  );
}

function EditReturn({ row }: { row: PurchaseReturnDetail }) {
  const router = useRouter();
  const receipt = goodsReceiptsApi.useOne(row.receipt.id);
  const update = purchaseReturnsApi.useUpdate(row.id);
  const href = `/goods-receipts/returns/${row.id}`;
  return (
    <QueryState query={receipt}>
      {(data) => (
        <ReturnForm
          receipt={data}
          row={row}
          backHref={href}
          save={update}
          onSave={(input) => update.mutate(input, { onSuccess: () => router.replace(href) })}
        />
      )}
    </QueryState>
  );
}

type ReturnFormProps = {
  receipt: GoodsReceiptDetail;
  row?: PurchaseReturnDetail;
  backHref: string;
  save: { isPending: boolean; error: Error | null };
  onSave: (input: ReturnInput) => void;
};

function ReturnForm({ receipt, row, backHref, save, onSave }: ReturnFormProps) {
  const t = useTranslations("GoodsReceipts");
  const documentT = useTranslations("Documents");
  const format = useFormatters();
  const lines = receipt.lines
    .map((line) => ({
      ...line,
      left: new Decimal(line.accepted).minus(line.returned).toFixed(4) as AmountText,
    }))
    .filter((line) => Number(line.left) > 0);

  function submit(form: FormData) {
    onSave({
      date: textOf(form, "date"),
      reason: textOf(form, "reason"),
      lines: lines
        .map(({ id }) => ({ receiptLineId: id, quantity: amountOf(form, `quantity-${id}`) }))
        .filter((line) => Number(line.quantity) > 0),
    });
  }

  return (
    <RecordForm listHref={backHref} editable save={save} onSave={submit}>
      <Card title={`${t("receipt")}: ${receipt.number}`}>
        <div className="grid gap-4 md:grid-cols-2">
          <TextField
            label={documentT("date")}
            name="date"
            type="date"
            max={today()}
            defaultValue={row?.date ?? today()}
            required
          />
          <TextField
            label={documentT("reason")}
            name="reason"
            minLength={3}
            maxLength={300}
            autoComplete="off"
            defaultValue={row?.reason}
            required
          />
        </div>
      </Card>
      <Card title={documentT("items")}>
        <div className="space-y-3">
          {lines.map(({ id, item, unit, left }) => {
            const saved = row?.lines.find((line) => line.receiptLineId === id);
            return (
              <div
                key={id}
                role="group"
                aria-label={item.name}
                className="grid items-end gap-3 rounded-lg border border-border p-3 sm:grid-cols-[1fr_14rem]"
              >
                <div>
                  <p className="font-medium">{item.name}</p>
                  <p className="text-sm text-muted">
                    {t("mayGoBack", {
                      sku: item.sku,
                      quantity: `${format.number(left)} ${unit.name}`,
                    })}
                  </p>
                </div>
                <AmountField
                  label={t("goesBack")}
                  name={`quantity-${id}`}
                  decimals={4}
                  defaultValue={saved && trimAmount(saved.quantity)}
                />
              </div>
            );
          })}
        </div>
      </Card>
    </RecordForm>
  );
}

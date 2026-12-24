"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { LineRows, withKeys } from "@/components/shared/line-rows";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { RecordForm } from "@/components/shared/record-form";
import { AmountField } from "@/components/ui/amount-field";
import { Card } from "@/components/ui/card";
import { SelectField } from "@/components/ui/select-field";
import { TextAreaField } from "@/components/ui/text-area-field";
import { TextField } from "@/components/ui/text-field";
import { ItemSelect, useItems } from "@/features/products/item-select";
import { SupplierSelect } from "@/features/suppliers/supplier-select";
import { today } from "@/lib/dates";
import { optionalOf, textOf, toAmount, trimAmount } from "@/lib/form";
import { decimalOf, moneyText, netOf, percentOf, sum } from "@/lib/math";
import { useNewId } from "@/lib/new-id";
import { useFormatters } from "@/lib/use-formatters";
import { type OrderInput, type PurchaseOrderDetail, purchaseOrdersApi } from "./api";

export function NewOrderPage() {
  const t = useTranslations("PurchaseOrders");
  const router = useRouter();
  const id = useNewId();
  const create = purchaseOrdersApi.useCreate();
  return (
    <>
      <PageHeader title={t("add")} />
      <OrderForm
        backHref="/purchase-orders"
        save={create}
        onSave={(input) =>
          create.mutate(
            { ...input, id },
            { onSuccess: () => router.push(`/purchase-orders/${id}`) },
          )
        }
      />
    </>
  );
}

export function EditOrderPage({ id }: { id: string }) {
  const t = useTranslations("Documents");
  const router = useRouter();
  const order = purchaseOrdersApi.useOne(id);
  const update = purchaseOrdersApi.useUpdate(id);
  const href = `/purchase-orders/${id}`;
  return (
    <>
      <PageHeader title={t("editNumber", { number: order.data?.number ?? "" })} />
      <QueryState query={order}>
        {(data) => (
          <OrderForm
            order={data}
            backHref={href}
            save={update}
            onSave={(input) => update.mutate(input, { onSuccess: () => router.push(href) })}
          />
        )}
      </QueryState>
    </>
  );
}

const emptyLine = { itemId: "", unitId: "", quantity: "", unitCost: "", discount: "", taxRate: "" };

type OrderFormProps = {
  order?: PurchaseOrderDetail;
  backHref: string;
  save: { isPending: boolean; error: Error | null };
  onSave: (input: OrderInput) => void;
};

function OrderForm({ order, backHref, save, onSave }: OrderFormProps) {
  const t = useTranslations("PurchaseOrders");
  const documentT = useTranslations("Documents");
  const format = useFormatters();
  const { data: items = [] } = useItems();
  const [landedCost, setLandedCost] = useState(trimAmount(order?.landedCost ?? ""));
  const [lines, setLines] = useState(() =>
    withKeys(
      order?.lines.map((line) => ({
        itemId: line.item.id,
        unitId: line.unit.id,
        quantity: trimAmount(line.quantity),
        unitCost: trimAmount(line.unitCost ?? ""),
        discount: trimAmount(line.discount ?? ""),
        taxRate: trimAmount(line.taxRate ?? ""),
      })) ?? [emptyLine],
    ),
  );
  const savedLine = (itemId: string) => order?.lines.find((line) => line.item.id === itemId);

  const nets = lines.map(netOf);
  const taxes = lines.map((line, index) => percentOf(nets[index]!, line.taxRate));
  const [net, tax] = [sum(nets), sum(taxes)];
  const total = net.plus(tax).plus(decimalOf(landedCost));

  function submit(form: FormData) {
    onSave({
      supplierId: textOf(form, "supplierId"),
      date: textOf(form, "date"),
      expectedDate: optionalOf(form, "expectedDate"),
      landedCost: toAmount(landedCost),
      note: optionalOf(form, "note"),
      lines: lines.map(({ itemId, unitId, ...line }) => ({
        itemId,
        unitId,
        quantity: toAmount(line.quantity),
        unitCost: toAmount(line.unitCost),
        discount: toAmount(line.discount),
        taxRate: toAmount(line.taxRate),
      })),
    });
  }

  return (
    <RecordForm listHref={backHref} editable save={save} onSave={submit}>
      <Card title={documentT("details")}>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <SupplierSelect
            name="supplierId"
            current={order?.supplier}
            defaultValue={order?.supplier.id ?? ""}
          />
          <TextField
            label={documentT("date")}
            name="date"
            type="date"
            max={today()}
            defaultValue={order?.date ?? today()}
            required
          />
          <TextField
            label={t("expectedDate")}
            name="expectedDate"
            type="date"
            defaultValue={order?.expectedDate ?? ""}
          />
          <TextAreaField
            label={documentT("note")}
            name="note"
            rows={2}
            maxLength={1000}
            defaultValue={order?.note ?? ""}
            className="md:col-span-2 xl:col-span-3"
          />
        </div>
      </Card>

      <Card title={documentT("items")}>
        <LineRows lines={lines} onChange={setLines} empty={emptyLine}>
          {(line, update) => {
            const saved = savedLine(line.itemId);
            const units =
              items.find((item) => item.id === line.itemId)?.units ?? (saved ? [saved.unit] : []);
            const index = lines.indexOf(line);
            return (
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
                <ItemSelect
                  current={saved?.item}
                  value={line.itemId}
                  onChange={(item) =>
                    update({
                      itemId: item?.id ?? "",
                      unitId: item?.units[0]?.id ?? "",
                      unitCost: line.unitCost || trimAmount(item?.defaultCost ?? ""),
                    })
                  }
                  className="col-span-2 lg:col-span-4"
                />
                <SelectField
                  label={documentT("unit")}
                  value={line.unitId}
                  onChange={(event) => update({ unitId: event.target.value })}
                  options={units.map(({ id, name }) => ({ value: id, label: name }))}
                  required
                  className="col-span-2"
                />
                <AmountField
                  label={documentT("quantity")}
                  decimals={4}
                  value={line.quantity}
                  onChange={(event) => update({ quantity: event.target.value })}
                  required
                />
                <AmountField
                  label={t("unitPrice")}
                  decimals={6}
                  value={line.unitCost}
                  onChange={(event) => update({ unitCost: event.target.value })}
                  required
                />
                <AmountField
                  label={t("discount")}
                  value={line.discount}
                  onChange={(event) => update({ discount: event.target.value })}
                />
                <AmountField
                  label={t("taxRate")}
                  value={line.taxRate}
                  onChange={(event) => update({ taxRate: event.target.value })}
                />
                <p className="col-span-2 self-end text-right text-sm lg:pb-2.5">
                  <span className="text-muted">{t("lineTotal")}</span>{" "}
                  <strong className="numeric font-semibold">
                    {format.money(moneyText(nets[index]!.plus(taxes[index]!)))}
                  </strong>
                </p>
              </div>
            );
          }}
        </LineRows>
      </Card>

      <Card title={documentT("total")}>
        <div className="grid items-start gap-4 md:grid-cols-2">
          <AmountField
            label={t("landedCost")}
            hint={t("landedCostHint")}
            value={landedCost}
            onChange={(event) => setLandedCost(event.target.value)}
          />
          <Totals
            rows={[
              [t("net"), format.money(moneyText(net))],
              [t("tax"), format.money(moneyText(tax))],
              [t("landedCost"), format.money(moneyText(decimalOf(landedCost)))],
            ]}
            total={[documentT("total"), format.money(moneyText(total))]}
          />
        </div>
      </Card>
    </RecordForm>
  );
}

type TotalsProps = { rows: [string, string][]; total: [string, string] };

export function Totals({ rows, total }: TotalsProps) {
  return (
    <dl className="space-y-2 text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="flex justify-between gap-4">
          <dt className="text-muted">{label}</dt>
          <dd className="numeric">{value}</dd>
        </div>
      ))}
      <div className="flex justify-between gap-4 border-t border-border pt-2 text-base font-semibold">
        <dt>{total[0]}</dt>
        <dd className="numeric">{total[1]}</dd>
      </div>
    </dl>
  );
}

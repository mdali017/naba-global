"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { RecordForm } from "@/components/shared/record-form";
import { AmountField } from "@/components/ui/amount-field";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { TextAreaField } from "@/components/ui/text-area-field";
import { TextField } from "@/components/ui/text-field";
import { Totals } from "@/features/purchase-orders/order-form";
import { SupplierSelect, useSupplierOptions } from "@/features/suppliers/supplier-select";
import { addDays, today } from "@/lib/dates";
import { optionalOf, textOf, toAmount } from "@/lib/form";
import { decimalOf, moneyText, sum } from "@/lib/math";
import { useNewId } from "@/lib/new-id";
import { useFormatters } from "@/lib/use-formatters";
import {
  type BillInput,
  type SupplierBillDetail,
  supplierBillsApi,
  useUnbilledReceipts,
} from "./api";

export function NewBillPage() {
  const t = useTranslations("SupplierBills");
  const router = useRouter();
  const id = useNewId();
  const create = supplierBillsApi.useCreate();
  return (
    <>
      <PageHeader title={t("add")} />
      <BillForm
        backHref="/supplier-bills"
        save={create}
        onSave={(input) =>
          create.mutate({ ...input, id }, { onSuccess: () => router.push(`/supplier-bills/${id}`) })
        }
      />
    </>
  );
}

export function EditBillPage({ id }: { id: string }) {
  const t = useTranslations("Documents");
  const router = useRouter();
  const bill = supplierBillsApi.useOne(id);
  const update = supplierBillsApi.useUpdate(id);
  const href = `/supplier-bills/${id}`;
  return (
    <>
      <PageHeader title={t("editNumber", { number: bill.data?.number ?? "" })} />
      <QueryState query={bill}>
        {(data) => (
          <BillForm
            bill={data}
            backHref={href}
            save={update}
            onSave={(input) => update.mutate(input, { onSuccess: () => router.push(href) })}
          />
        )}
      </QueryState>
    </>
  );
}

type BillFormProps = {
  bill?: SupplierBillDetail;
  backHref: string;
  save: { isPending: boolean; error: Error | null };
  onSave: (input: BillInput) => void;
};

function BillForm({ bill, backHref, save, onSave }: BillFormProps) {
  const t = useTranslations("SupplierBills");
  const documentT = useTranslations("Documents");
  const receiptsT = useTranslations("GoodsReceipts");
  const format = useFormatters();
  const params = useSearchParams();
  const { data: suppliers = [] } = useSupplierOptions();
  const [supplierId, setSupplierId] = useState(bill?.supplier.id ?? params.get("supplier") ?? "");
  const [chosen, setChosen] = useState<string[]>(() => {
    const first = params.get("receipt");
    return bill?.receipts.map((receipt) => receipt.id) ?? (first ? [first] : []);
  });
  const [date, setDate] = useState(bill?.date ?? today());
  // Until someone types, these follow the receipts and the supplier's usual days.
  const [dueDate, setDueDate] = useState(bill?.dueDate);
  const [net, setNet] = useState<string | undefined>(bill?.netAmount);
  const [tax, setTax] = useState<string>(bill?.taxAmount ?? "");

  const unbilled = useUnbilledReceipts(supplierId);
  const own = bill?.supplier.id === supplierId ? bill.receipts : [];
  const receipts = [
    ...own,
    ...(unbilled.data?.rows ?? []),
  ];
  const picked = receipts.filter((receipt) => chosen.includes(receipt.id));
  const goods = moneyText(sum(picked.map((receipt) => receipt.openValue ?? 0)));
  const paymentDays = suppliers.find((supplier) => supplier.id === supplierId)?.paymentDays ?? 0;
  const due = dueDate ?? addDays(date, paymentDays);
  const netAmount = net ?? goods;

  function submit(form: FormData) {
    onSave({
      supplierId,
      receiptIds: picked.map((receipt) => receipt.id),
      invoiceNumber: textOf(form, "invoiceNumber"),
      date,
      dueDate: due,
      netAmount: toAmount(netAmount),
      taxAmount: toAmount(tax),
      note: optionalOf(form, "note"),
    });
  }

  return (
    <RecordForm
      listHref={backHref}
      editable
      // Without the receipts the amount would still be zero.
      ready={!supplierId || unbilled.isSuccess}
      save={save}
      onSave={submit}
    >
      <Card title={t("receipts")}>
        <SupplierSelect
          current={bill?.supplier}
          value={supplierId}
          onChange={(event) => {
            setSupplierId(event.target.value);
            setChosen([]);
          }}
          className="max-w-xl"
        />
        {supplierId && (
          <fieldset className="mt-4">
            <legend className="text-sm font-medium">{t("chooseReceipts")}</legend>
            <QueryState query={unbilled}>
              {() =>
                receipts.length === 0 ? (
                  <p className="mt-1 text-sm text-muted">{t("noReceipts")}</p>
                ) : (
                  receipts.map(({ id, number, date: received, openValue, challanNumber }, index) => (
                    <Checkbox
                      key={id}
                      label={[
                        number,
                        challanNumber,
                        format.date(received),
                        openValue && format.money(openValue),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                      checked={chosen.includes(id)}
                      // The browser then says what is missing when nothing is chosen.
                      required={index === 0 && picked.length === 0}
                      onChange={(event) =>
                        setChosen(
                          event.target.checked ? [...chosen, id] : chosen.filter((row) => row !== id),
                        )
                      }
                    />
                  ))
                )
              }
            </QueryState>
          </fieldset>
        )}
      </Card>

      <Card title={t("invoice")}>
        <div className="grid gap-4 md:grid-cols-3">
          <TextField
            label={t("invoiceNumber")}
            hint={t("invoiceHint")}
            name="invoiceNumber"
            maxLength={60}
            autoComplete="off"
            defaultValue={bill?.invoiceNumber}
            required
          />
          <TextField
            label={documentT("date")}
            type="date"
            max={today()}
            value={date}
            onChange={(event) => setDate(event.target.value)}
            required
          />
          <TextField
            label={t("dueDate")}
            type="date"
            min={date}
            value={due}
            onChange={(event) => setDueDate(event.target.value)}
            required
          />
          <AmountField
            label={t("netAmount")}
            hint={t("netHint", { amount: format.money(goods) })}
            value={netAmount}
            onChange={(event) => setNet(event.target.value)}
            required
          />
          <AmountField
            label={t("taxAmount")}
            value={tax}
            onChange={(event) => setTax(event.target.value)}
          />
          <Totals
            rows={[]}
            total={[
              documentT("total"),
              format.money(moneyText(decimalOf(netAmount).plus(decimalOf(tax)))),
            ]}
          />
          <TextAreaField
            label={documentT("note")}
            name="note"
            rows={2}
            maxLength={1000}
            defaultValue={bill?.note ?? ""}
            className="md:col-span-3"
          />
        </div>
        <p className="mt-4 text-sm text-muted">{receiptsT("noStockHint")}</p>
      </Card>
    </RecordForm>
  );
}

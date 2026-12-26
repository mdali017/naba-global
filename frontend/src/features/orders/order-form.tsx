"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { LineRows, withKeys } from "@/components/shared/line-rows";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { RecordForm } from "@/components/shared/record-form";
import { Totals } from "@/components/shared/totals";
import { Alert } from "@/components/ui/alert";
import { AmountField } from "@/components/ui/amount-field";
import { Card } from "@/components/ui/card";
import { SelectField } from "@/components/ui/select-field";
import { TextAreaField } from "@/components/ui/text-area-field";
import { TextField } from "@/components/ui/text-field";
import { useExecutives } from "@/features/dealers/api";
import { DealerSelect, useDealerOptions } from "@/features/dealers/dealer-select";
import { ItemSelect, useItems } from "@/features/products/item-select";
import { today } from "@/lib/dates";
import { toAmount, trimAmount } from "@/lib/form";
import { useNewId } from "@/lib/new-id";
import { useSession } from "@/lib/session-context";
import { useApiErrorText } from "@/lib/use-api-error-text";
import { useDebounced } from "@/lib/use-debounced";
import { useFormatters } from "@/lib/use-formatters";
import { type OrderDetail, type OrderInput, ordersApi, type Quote, useQuote } from "./api";
import { CreditCheck } from "./credit-check";

export function NewOrderPage() {
  const t = useTranslations("Orders");
  const router = useRouter();
  const id = useNewId();
  const create = ordersApi.useCreate();
  return (
    <>
      <PageHeader title={t("add")} />
      <OrderForm
        backHref="/orders"
        save={create}
        onSave={(input) =>
          create.mutate({ ...input, id }, { onSuccess: () => router.replace(`/orders/${id}`) })
        }
      />
    </>
  );
}

export function EditOrderPage({ id }: { id: string }) {
  const t = useTranslations("Documents");
  const router = useRouter();
  const order = ordersApi.useOne(id);
  const update = ordersApi.useUpdate(id);
  const href = `/orders/${id}`;
  return (
    <>
      <PageHeader title={t("editNumber", { number: order.data?.number ?? "" })} />
      <QueryState query={order}>
        {(data) => (
          <OrderForm
            order={data}
            backHref={href}
            save={update}
            onSave={(input) => update.mutate(input, { onSuccess: () => router.replace(href) })}
          />
        )}
      </QueryState>
    </>
  );
}

const sellable = ["FINISHED_GOOD", "TRADING_GOOD"] as const;
const emptyLine = { itemId: "", unitId: "", quantity: "", unitPrice: "", discount: "" };

type OrderFormProps = {
  order?: OrderDetail;
  backHref: string;
  save: { isPending: boolean; error: Error | null };
  onSave: (input: OrderInput) => void;
};

function OrderForm({ order, backHref, save, onSave }: OrderFormProps) {
  const t = useTranslations("Orders");
  const documentT = useTranslations("Documents");
  const salesT = useTranslations("Sales");
  const dealersT = useTranslations("Dealers");
  const creditT = useTranslations("Credit");
  const format = useFormatters();
  const errorText = useApiErrorText();
  const { assignedOnly } = useSession();
  const { data: items = [] } = useItems();
  // The dealer in the address is only chosen once the list is there.
  const { data: dealers = [], isLoading } = useDealerOptions();
  const { data: executives = [] } = useExecutives();
  const firstDealer = useSearchParams().get("dealer") ?? "";

  // Prices depend on all of these, so they are kept here and not only in the form.
  const [head, setHead] = useState({
    dealerId: order?.dealer.id ?? firstDealer,
    salesExecutiveId: order?.salesExecutive?.id ?? "",
    date: order?.date ?? today(),
    deliveryDate: order?.deliveryDate ?? "",
    deliveryAddress: order?.deliveryAddress ?? "",
    paymentDays: order ? String(order.paymentDays) : "",
    discount: trimAmount(order?.orderDiscount ?? "").replace(/^0$/, ""),
    transportCharge: trimAmount(order?.transportCharge ?? "").replace(/^0$/, ""),
    note: order?.note ?? "",
  });
  const [lines, setLines] = useState(() =>
    withKeys(
      order?.lines.map((line) => ({
        itemId: line.item.id,
        unitId: line.unit.id,
        quantity: trimAmount(line.quantity),
        unitPrice: line.unitPrice === line.listPrice ? "" : trimAmount(line.unitPrice),
        discount: trimAmount(line.manualDiscount).replace(/^0$/, ""),
      })) ?? [emptyLine],
    ),
  );
  const field = (name: keyof typeof head) => ({
    value: head[name],
    onChange: (event: { target: { value: string } }) =>
      setHead({ ...head, [name]: event.target.value }),
  });
  const savedLine = (itemId: string) => order?.lines.find((line) => line.item.id === itemId);
  const dealer = dealers.find((row) => row.id === head.dealerId);

  const input: OrderInput = {
    dealerId: head.dealerId,
    salesExecutiveId: head.salesExecutiveId || null,
    date: head.date,
    deliveryDate: head.deliveryDate || null,
    deliveryAddress: head.deliveryAddress.trim() || null,
    paymentDays: head.paymentDays ? Number(toAmount(head.paymentDays)) : null,
    discount: toAmount(head.discount),
    transportCharge: toAmount(head.transportCharge),
    note: head.note.trim() || null,
    lines: lines.map(({ itemId, unitId, quantity, unitPrice, discount }) => ({
      itemId,
      unitId,
      quantity: toAmount(quantity),
      unitPrice: unitPrice ? toAmount(unitPrice) : null,
      discount: toAmount(discount),
    })),
  };
  const isComplete =
    Boolean(input.dealerId && input.date) &&
    input.lines.every((line) => line.itemId && line.unitId && Number(line.quantity) > 0);
  // As text, so it only changes when something in it does.
  const asked = useDebounced(isComplete ? JSON.stringify({ ...input, note: null }) : "");
  const quote = useQuote(asked ? (JSON.parse(asked) as OrderInput) : null);
  const priced = isComplete && !quote.isError ? quote.data : undefined;
  const byHand = lines.some((line) => line.discount) || Boolean(head.discount);
  const mayDiscount = priced?.discountEnabled || byHand;

  return (
    <RecordForm
      listHref={backHref}
      editable
      ready={!isLoading}
      save={save}
      onSave={() => onSave(input)}
    >
      <Card title={documentT("details")}>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <DealerSelect current={order?.dealer} {...field("dealerId")} />
          <TextField
            label={documentT("date")}
            type="date"
            max={today()}
            {...field("date")}
            required
          />
          <TextField
            label={t("deliveryDate")}
            type="date"
            min={head.date}
            {...field("deliveryDate")}
          />
          <AmountField
            label={t("paymentDays")}
            hint={
              dealer &&
              t("paymentDaysHint", {
                days: format.number(dealer.creditMode === "CASH_ONLY" ? 0 : dealer.creditDays),
              })
            }
            decimals={0}
            pattern="[0-9০-৯]{1,4}"
            {...field("paymentDays")}
          />
          {!assignedOnly && (
            <SelectField
              label={dealersT("salesExecutive")}
              {...field("salesExecutiveId")}
              options={[
                { value: "", label: t("ownExecutive") },
                ...executives.map(({ id, name }) => ({ value: id, label: name })),
              ]}
            />
          )}
          <TextAreaField
            label={dealersT("deliveryAddress")}
            hint={t("addressHint")}
            rows={2}
            maxLength={500}
            {...field("deliveryAddress")}
          />
          <TextAreaField
            label={documentT("note")}
            rows={2}
            maxLength={1000}
            {...field("note")}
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
            const price = priced?.lines.find((row) => row.itemId === line.itemId);
            return (
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
                <ItemSelect
                  types={sellable}
                  current={saved?.item}
                  value={line.itemId}
                  onChange={(item) =>
                    update({
                      itemId: item?.id ?? "",
                      unitId: item?.units[0]?.id ?? "",
                      unitPrice: "",
                    })
                  }
                  className="col-span-2 lg:col-span-4"
                />
                <SelectField
                  label={documentT("unit")}
                  value={line.unitId}
                  onChange={(event) => update({ unitId: event.target.value, unitPrice: "" })}
                  options={units.map(({ id, name }) => ({ value: id, label: name }))}
                  required
                  className="col-span-2"
                />
                <AmountField
                  label={documentT("quantity")}
                  hint={
                    price?.available
                      ? t("available", { quantity: format.number(price.available) })
                      : undefined
                  }
                  decimals={4}
                  value={line.quantity}
                  onChange={(event) => update({ quantity: event.target.value })}
                  required
                />
                <AmountField
                  label={t("unitPrice")}
                  hint={price && t("listPrice", { price: format.money(price.listPrice) })}
                  placeholder={t("fromList")}
                  value={line.unitPrice}
                  onChange={(event) => update({ unitPrice: event.target.value })}
                />
                {mayDiscount && (
                  <AmountField
                    label={t("discount")}
                    hint={price && price.rules.length > 0 ? price.rules.join(", ") : undefined}
                    value={line.discount}
                    onChange={(event) => update({ discount: event.target.value })}
                  />
                )}
                <p className="col-span-2 self-start text-right text-sm lg:col-start-5 lg:pt-8">
                  <span className="text-muted">{t("lineTotal")}</span>{" "}
                  <strong className="numeric font-semibold">
                    {price ? format.money(price.grossAmount) : "–"}
                  </strong>
                </p>
              </div>
            );
          }}
        </LineRows>
      </Card>

      <Card title={documentT("total")}>
        <div className="grid items-start gap-4 md:grid-cols-2">
          <div className="space-y-4">
            <AmountField label={t("transport")} {...field("transportCharge")} />
            {mayDiscount && (
              <AmountField
                label={t("orderDiscount")}
                hint={priced && priced.rules.length > 0 ? priced.rules.join(", ") : undefined}
                {...field("discount")}
              />
            )}
          </div>
          {priced ? (
            <OrderTotals amounts={priced} withVat={priced.vatEnabled} />
          ) : quote.isError && isComplete ? (
            <Alert>{errorText(quote.error)}</Alert>
          ) : (
            <p className="text-sm text-muted">{t("totalsHint")}</p>
          )}
        </div>
      </Card>

      {priced && (
        <Card title={creditT("title")}>
          <CreditCheck credit={priced.credit} />
          {priced.credit.problems.length > 0 && (
            <p className="mt-4 text-sm text-muted">{salesT("mayStillSave")}</p>
          )}
        </Card>
      )}
    </RecordForm>
  );
}

type OrderTotalsProps = {
  amounts: Pick<
    Quote,
    | "grossAmount"
    | "discountAmount"
    | "netAmount"
    | "taxAmount"
    | "transportCharge"
    | "total"
    | "pricesIncludeVat"
  >;
  withVat: boolean;
};

export function OrderTotals({ amounts, withVat }: OrderTotalsProps) {
  const t = useTranslations("Orders");
  const documentT = useTranslations("Documents");
  const format = useFormatters();
  const rows: [string, string][] = [[t("gross"), format.money(amounts.grossAmount)]];
  if (Number(amounts.discountAmount) > 0) {
    rows.push([t("discount"), `− ${format.money(amounts.discountAmount)}`]);
  }
  if (withVat) {
    rows.push([
      t(amounts.pricesIncludeVat ? "taxInside" : "tax"),
      format.money(amounts.taxAmount),
    ]);
  }
  if (Number(amounts.transportCharge) > 0) {
    rows.push([t("transport"), format.money(amounts.transportCharge)]);
  }
  return <Totals rows={rows} total={[documentT("total"), format.money(amounts.total)]} />;
}

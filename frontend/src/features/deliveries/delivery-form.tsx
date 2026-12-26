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
import { type OrderDetail, ordersApi } from "@/features/orders/api";
import { today } from "@/lib/dates";
import { amountOf, optionalOf, textOf, trimAmount } from "@/lib/form";
import { useNewId } from "@/lib/new-id";
import { useFormatters } from "@/lib/use-formatters";
import { deliveriesApi, type DeliveryDetail, type DeliveryInput } from "./api";

const openOrders = new URLSearchParams({ open: "true" });

export function NewDeliveryPage() {
  const t = useTranslations("Deliveries");
  const [orderId, setOrderId] = useState(useSearchParams().get("order") ?? "");
  const orders = ordersApi.useList(openOrders);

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
                  ...rows.map(({ id, number, dealer }) => ({
                    value: id,
                    label: `${number}, ${dealer.name}`,
                  })),
                ]}
                className="max-w-xl"
              />
            )}
          </QueryState>
        </Card>
        {orderId && <DeliveryForOrder key={orderId} orderId={orderId} />}
      </div>
    </>
  );
}

function DeliveryForOrder({ orderId }: { orderId: string }) {
  const router = useRouter();
  const id = useNewId();
  const order = ordersApi.useOne(orderId);
  const create = deliveriesApi.useCreate();
  return (
    <QueryState query={order}>
      {(data) => (
        <DeliveryForm
          order={data}
          backHref="/deliveries"
          save={create}
          onSave={(input) =>
            create.mutate({ ...input, id }, { onSuccess: () => router.replace(`/deliveries/${id}`) })
          }
        />
      )}
    </QueryState>
  );
}

export function EditDeliveryPage({ id }: { id: string }) {
  const t = useTranslations("Documents");
  const delivery = deliveriesApi.useOne(id);
  return (
    <>
      <PageHeader title={t("editNumber", { number: delivery.data?.number ?? "" })} />
      <QueryState query={delivery}>{(data) => <EditDelivery delivery={data} />}</QueryState>
    </>
  );
}

function EditDelivery({ delivery }: { delivery: DeliveryDetail }) {
  const router = useRouter();
  const order = ordersApi.useOne(delivery.order.id);
  const update = deliveriesApi.useUpdate(delivery.id);
  const href = `/deliveries/${delivery.id}`;
  return (
    <QueryState query={order}>
      {(data) => (
        <DeliveryForm
          order={data}
          delivery={delivery}
          backHref={href}
          save={update}
          onSave={(input) => update.mutate(input, { onSuccess: () => router.replace(href) })}
        />
      )}
    </QueryState>
  );
}

type DeliveryFormProps = {
  order: OrderDetail;
  delivery?: DeliveryDetail;
  backHref: string;
  save: { isPending: boolean; error: Error | null };
  onSave: (input: DeliveryInput) => void;
};

function DeliveryForm({ order, delivery, backHref, save, onSave }: DeliveryFormProps) {
  const t = useTranslations("Deliveries");
  const documentT = useTranslations("Documents");
  const format = useFormatters();
  // What is still to go out. A line that is complete is only shown when this delivery has it.
  const lines = order.lines.filter(
    (line) =>
      Number(line.remaining) > 0 || delivery?.lines.some((saved) => saved.orderLineId === line.id),
  );

  function submit(form: FormData) {
    onSave({
      orderId: order.id,
      date: textOf(form, "date"),
      driver: optionalOf(form, "driver"),
      vehicle: optionalOf(form, "vehicle"),
      contact: optionalOf(form, "contact"),
      note: optionalOf(form, "note"),
      lines: lines
        .map(({ id }) => ({ orderLineId: id, quantity: amountOf(form, `quantity-${id}`) }))
        .filter((line) => Number(line.quantity) > 0),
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
            min={order.date}
            max={today()}
            defaultValue={delivery?.date ?? today()}
            required
          />
          <TextField
            label={t("vehicle")}
            name="vehicle"
            maxLength={50}
            autoComplete="off"
            defaultValue={delivery?.vehicle ?? ""}
          />
          <TextField
            label={t("driver")}
            name="driver"
            maxLength={100}
            autoComplete="off"
            defaultValue={delivery?.driver ?? ""}
          />
          <TextField
            label={t("contact")}
            name="contact"
            type="tel"
            maxLength={40}
            autoComplete="off"
            defaultValue={delivery?.contact ?? ""}
          />
          <TextAreaField
            label={documentT("note")}
            name="note"
            rows={2}
            maxLength={1000}
            defaultValue={delivery?.note ?? ""}
            className="md:col-span-2"
          />
        </div>
      </Card>
      <Card title={documentT("items")}>
        <div className="space-y-3">
          {lines.map(({ id, item, unit, remaining }) => {
            const saved = delivery?.lines.find((line) => line.orderLineId === id);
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
                    {t("stillToGo", {
                      sku: item.sku,
                      quantity: `${format.number(remaining)} ${unit.name}`,
                    })}
                  </p>
                </div>
                <AmountField
                  label={t("goesOut")}
                  name={`quantity-${id}`}
                  decimals={4}
                  defaultValue={
                    saved ? trimAmount(saved.quantity) : delivery ? "" : trimAmount(remaining)
                  }
                />
              </div>
            );
          })}
        </div>
      </Card>
    </RecordForm>
  );
}

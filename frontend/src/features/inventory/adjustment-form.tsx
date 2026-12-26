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
import { TextField } from "@/components/ui/text-field";
import { ItemSelect, useItems } from "@/features/products/item-select";
import { today } from "@/lib/dates";
import { textOf, toAmount, trimAmount } from "@/lib/form";
import { useNewId } from "@/lib/new-id";
import { useSession } from "@/lib/session-context";
import {
  type AdjustmentDetail,
  type AdjustmentInput,
  type AdjustmentType,
  adjustmentsApi,
  adjustmentTypes,
} from "./api";

export function NewAdjustmentPage() {
  const t = useTranslations("Inventory");
  const router = useRouter();
  const id = useNewId();
  const create = adjustmentsApi.useCreate();
  return (
    <>
      <PageHeader title={t("addAdjustment")} />
      <AdjustmentForm
        backHref="/inventory/adjustments"
        save={create}
        onSave={(input) =>
          create.mutate(
            { ...input, id },
            { onSuccess: () => router.replace(`/inventory/adjustments/${id}`) },
          )
        }
      />
    </>
  );
}

export function EditAdjustmentPage({ id }: { id: string }) {
  const t = useTranslations("Documents");
  const router = useRouter();
  const adjustment = adjustmentsApi.useOne(id);
  const update = adjustmentsApi.useUpdate(id);
  const href = `/inventory/adjustments/${id}`;
  return (
    <>
      <PageHeader title={t("editNumber", { number: adjustment.data?.number ?? "" })} />
      <QueryState query={adjustment}>
        {(data) => (
          <AdjustmentForm
            adjustment={data}
            backHref={href}
            save={update}
            onSave={(input) => update.mutate(input, { onSuccess: () => router.replace(href) })}
          />
        )}
      </QueryState>
    </>
  );
}

const emptyLine = { itemId: "", quantity: "", unitCost: "" };

type AdjustmentFormProps = {
  adjustment?: AdjustmentDetail;
  backHref: string;
  save: { isPending: boolean; error: Error | null };
  onSave: (input: AdjustmentInput) => void;
};

function AdjustmentForm({ adjustment, backHref, save, onSave }: AdjustmentFormProps) {
  const t = useTranslations("Inventory");
  const typeT = useTranslations("AdjustmentTypes");
  const documentT = useTranslations("Documents");
  const { permissions } = useSession();
  const { data: items = [] } = useItems();
  const [type, setType] = useState<AdjustmentType>(adjustment?.type ?? "COUNT");
  const [lines, setLines] = useState(() =>
    withKeys(
      adjustment?.lines.map((line) => ({
        itemId: line.item.id,
        quantity: trimAmount(line.quantity),
        unitCost: trimAmount(line.unitCost ?? ""),
      })) ?? [emptyLine],
    ),
  );
  const mayOpen = permissions.includes("inventory.approve") && permissions.includes("cost.view");
  const savedItem = (itemId: string) =>
    adjustment?.lines.find((line) => line.item.id === itemId)?.item;

  function submit(form: FormData) {
    onSave({
      type,
      date: textOf(form, "date"),
      reason: textOf(form, "reason"),
      lines: lines.map(({ itemId, quantity, unitCost }) => ({
        itemId,
        quantity: toAmount(quantity),
        ...(type === "OPENING" && { unitCost: toAmount(unitCost) }),
      })),
    });
  }

  return (
    <RecordForm listHref={backHref} editable save={save} onSave={submit}>
      <Card title={documentT("details")}>
        <div className="grid gap-4 md:grid-cols-3">
          <SelectField
            label={t("adjustmentType")}
            hint={t(`typeHint.${type}`)}
            value={type}
            onChange={(event) => setType(event.target.value as AdjustmentType)}
            options={adjustmentTypes
              .filter((name) => name !== "OPENING" || mayOpen)
              .map((name) => ({ value: name, label: typeT(name) }))}
          />
          <TextField
            label={documentT("date")}
            name="date"
            type="date"
            max={today()}
            defaultValue={adjustment?.date ?? today()}
            required
          />
          <TextField
            label={documentT("reason")}
            name="reason"
            minLength={3}
            maxLength={300}
            autoComplete="off"
            defaultValue={adjustment?.reason}
            required
          />
        </div>
      </Card>
      <Card title={documentT("items")}>
        <LineRows lines={lines} onChange={setLines} empty={emptyLine}>
          {(line, update) => {
            const saved = savedItem(line.itemId);
            const unit =
              items.find((item) => item.id === line.itemId)?.units[0]?.name ?? saved?.unit.name;
            return (
              <div className="grid gap-3 sm:grid-cols-4">
                <ItemSelect
                  current={saved}
                  value={line.itemId}
                  onChange={(item) => update({ itemId: item?.id ?? "" })}
                  className={type === "OPENING" ? "sm:col-span-2" : "sm:col-span-3"}
                />
                <AmountField
                  label={t(`quantity.${type}`) + (unit ? ` (${unit})` : "")}
                  decimals={4}
                  value={line.quantity}
                  onChange={(event) => update({ quantity: event.target.value })}
                  required
                />
                {type === "OPENING" && (
                  <AmountField
                    label={t("unitCost")}
                    decimals={6}
                    value={line.unitCost}
                    onChange={(event) => update({ unitCost: event.target.value })}
                    required
                  />
                )}
              </div>
            );
          }}
        </LineRows>
      </Card>
    </RecordForm>
  );
}

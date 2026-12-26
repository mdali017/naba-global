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
import { today } from "@/lib/dates";
import { amountOf, optionalOf, textOf, toAmount, trimAmount } from "@/lib/form";
import { useNewId } from "@/lib/new-id";
import { useSession } from "@/lib/session-context";
import {
  type CostName,
  costNames,
  type ProductionDetail,
  type ProductionInput,
  productionApi,
} from "./api";

export function NewProductionPage() {
  const t = useTranslations("Production");
  const router = useRouter();
  const id = useNewId();
  const create = productionApi.useCreate();
  return (
    <>
      <PageHeader title={t("add")} />
      <ProductionForm
        backHref="/production"
        save={create}
        onSave={(input) =>
          create.mutate({ ...input, id }, { onSuccess: () => router.replace(`/production/${id}`) })
        }
      />
    </>
  );
}

export function EditProductionPage({ id }: { id: string }) {
  const t = useTranslations("Documents");
  const router = useRouter();
  const production = productionApi.useOne(id);
  const update = productionApi.useUpdate(id);
  const href = `/production/${id}`;
  return (
    <>
      <PageHeader title={t("editNumber", { number: production.data?.number ?? "" })} />
      <QueryState query={production}>
        {(data) => (
          <ProductionForm
            production={data}
            backHref={href}
            save={update}
            onSave={(input) => update.mutate(input, { onSuccess: () => router.replace(href) })}
          />
        )}
      </QueryState>
    </>
  );
}

const emptyLine = { itemId: "", unitId: "", quantity: "", wasted: "" };

type ProductionFormProps = {
  production?: ProductionDetail;
  backHref: string;
  save: { isPending: boolean; error: Error | null };
  onSave: (input: ProductionInput) => void;
};

function ProductionForm({ production, backHref, save, onSave }: ProductionFormProps) {
  const t = useTranslations("Production");
  const documentT = useTranslations("Documents");
  const seesCost = useSession().permissions.includes("cost.view");
  const { data: items = [] } = useItems();
  const [outputItemId, setOutputItemId] = useState(production?.outputItem.id ?? "");
  const [lines, setLines] = useState(() =>
    withKeys(
      production?.lines.map((line) => ({
        itemId: line.item.id,
        unitId: line.unit.id,
        quantity: trimAmount(line.quantity),
        wasted: Number(line.wasted) ? trimAmount(line.wasted) : "",
      })) ?? [emptyLine],
    ),
  );
  const unit =
    items.find((item) => item.id === outputItemId)?.units[0]?.name ??
    production?.outputItem.unit.name;
  const withUnit = (label: string) => (unit ? `${label} (${unit})` : label);
  const saved = (name: "plannedQuantity" | "damagedQuantity") =>
    production && Number(production[name]) ? trimAmount(production[name]) : "";

  function submit(form: FormData) {
    onSave({
      date: textOf(form, "date"),
      operator: optionalOf(form, "operator"),
      outputItemId,
      plannedQuantity: amountOf(form, "plannedQuantity"),
      goodQuantity: amountOf(form, "goodQuantity"),
      damagedQuantity: amountOf(form, "damagedQuantity"),
      note: optionalOf(form, "note"),
      ...(seesCost && { costs: readCosts(form) }),
      lines: lines.map(({ itemId, unitId, quantity, wasted }) => ({
        itemId,
        unitId,
        quantity: toAmount(quantity),
        wasted: toAmount(wasted),
      })),
    });
  }

  return (
    <RecordForm listHref={backHref} editable save={save} onSave={submit}>
      <Card title={t("output")}>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <ItemSelect
            label={t("product")}
            types={["FINISHED_GOOD"]}
            current={production?.outputItem}
            value={outputItemId}
            onChange={(item) => setOutputItemId(item?.id ?? "")}
            className="xl:col-span-2"
          />
          <TextField
            label={documentT("date")}
            name="date"
            type="date"
            max={today()}
            defaultValue={production?.date ?? today()}
            required
          />
          <AmountField
            label={withUnit(t("goodQuantity"))}
            hint={t("goodHint")}
            name="goodQuantity"
            decimals={4}
            defaultValue={production && trimAmount(production.goodQuantity)}
            required
          />
          <AmountField
            label={withUnit(t("plannedQuantity"))}
            name="plannedQuantity"
            decimals={4}
            defaultValue={saved("plannedQuantity")}
          />
          <AmountField
            label={withUnit(t("damagedQuantity"))}
            hint={t("damagedHint")}
            name="damagedQuantity"
            decimals={4}
            defaultValue={saved("damagedQuantity")}
          />
          <TextField
            label={t("operator")}
            name="operator"
            maxLength={100}
            autoComplete="off"
            defaultValue={production?.operator ?? ""}
          />
          <TextAreaField
            label={documentT("note")}
            name="note"
            rows={2}
            maxLength={1000}
            defaultValue={production?.note ?? ""}
            className="md:col-span-2"
          />
        </div>
      </Card>

      <Card title={t("materials")}>
        <p className="mb-4 max-w-2xl text-sm text-muted">{t("materialsHint")}</p>
        <LineRows lines={lines} onChange={setLines} empty={emptyLine}>
          {(line, update) => {
            const savedLine = production?.lines.find((row) => row.item.id === line.itemId);
            const units =
              items.find((item) => item.id === line.itemId)?.units ??
              (savedLine ? [savedLine.unit] : []);
            return (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                <ItemSelect
                  types={["RAW_MATERIAL", "PACKAGING"]}
                  current={savedLine?.item}
                  value={line.itemId}
                  onChange={(item) =>
                    update({ itemId: item?.id ?? "", unitId: item?.units[0]?.id ?? "" })
                  }
                  className="col-span-2 sm:col-span-3"
                />
                <SelectField
                  label={documentT("unit")}
                  value={line.unitId}
                  onChange={(event) => update({ unitId: event.target.value })}
                  options={units.map(({ id, name }) => ({ value: id, label: name }))}
                  required
                  className="col-span-2 sm:col-span-1"
                />
                <AmountField
                  label={t("used")}
                  decimals={4}
                  value={line.quantity}
                  onChange={(event) => update({ quantity: event.target.value })}
                  required
                />
                <AmountField
                  label={t("wasted")}
                  decimals={4}
                  value={line.wasted}
                  onChange={(event) => update({ wasted: event.target.value })}
                />
              </div>
            );
          }}
        </LineRows>
      </Card>

      {seesCost && (
        <Card title={t("otherCosts")}>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <CostFields costs={production?.costs} />
          </div>
        </Card>
      )}
    </RecordForm>
  );
}

/** Labour, overhead, scrap and loss. Read them with readCosts(). */
export function CostFields({ costs }: { costs?: Record<CostName, string> }) {
  const t = useTranslations("Production");
  return costNames.map((name) => (
    <AmountField
      key={name}
      label={t(name)}
      hint={t(`costHint.${name}`)}
      name={name}
      defaultValue={costs && Number(costs[name]) ? costs[name] : ""}
    />
  ));
}

export const readCosts = (form: FormData) =>
  Object.fromEntries(costNames.map((name) => [name, amountOf(form, name)])) as Record<
    CostName,
    string
  >;

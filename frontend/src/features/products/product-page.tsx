"use client";

import { Plus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { ActiveField } from "@/components/shared/active-field";
import { type Column, DataTable } from "@/components/shared/data-table";
import { ImageField } from "@/components/shared/image-field";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { RecordForm } from "@/components/shared/record-form";
import { StatCard } from "@/components/shared/stat-card";
import { AmountField } from "@/components/ui/amount-field";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SelectField } from "@/components/ui/select-field";
import { TextField } from "@/components/ui/text-field";
import { useMasters } from "@/features/masters/api";
import { MasterSelect } from "@/features/masters/master-select";
import { amountOf, optionalOf, textOf, trimAmount } from "@/lib/form";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import {
  itemTypes,
  type PriceChange,
  type ProductDetail,
  productsApi,
  usePriceHistory,
  useSaveImage,
} from "./api";

export function NewProductPage() {
  const t = useTranslations("Products");
  return (
    <>
      <PageHeader title={t("add")} />
      <ProductForm />
    </>
  );
}

export function ProductPage({ id }: { id: string }) {
  const t = useTranslations("Products");
  const product = productsApi.useOne(id);
  return (
    <>
      <PageHeader title={product.data?.name ?? t("product")} />
      <QueryState query={product}>
        {(data) => (
          <div className="space-y-4">
            <StockCards product={data} />
            <ProductForm key={data.id} product={data} />
            <PictureCard product={data} />
            <PriceHistory id={id} />
          </div>
        )}
      </QueryState>
    </>
  );
}

function StockCards({ product }: { product: ProductDetail }) {
  const t = useTranslations("Products");
  const format = useFormatters();
  const { stock, unit } = product;
  const amount = (value: typeof stock.quantity) => `${format.number(value)} ${unit.name}`;
  return (
    <div className="grid grid-cols-1 gap-4 min-[22.5rem]:grid-cols-3">
      <StatCard label={t("inStock")} value={amount(stock.quantity)} />
      <StatCard label={t("reserved")} value={amount(stock.reserved)} />
      <StatCard label={t("available")} value={amount(stock.available)} />
    </div>
  );
}

/** One row of "other units". The key keeps React from mixing up rows when one is removed. */
type UnitRow = { key: number; unit: { id: string; name: string } | null; factor: string };

function ProductForm({ product }: { product?: ProductDetail }) {
  const t = useTranslations("Products");
  const typeT = useTranslations("ItemTypes");
  const router = useRouter();
  const { permissions } = useSession();
  const editable = permissions.includes("products.create");
  const seesCost = permissions.includes("cost.view");
  const save = productsApi.useSave(product?.id);
  const remove = productsApi.useRemove();
  const lists = useMasters("price_list");
  const [units, setUnits] = useState<UnitRow[]>(
    (product?.units ?? []).map(({ unit, factor }, key) => ({
      key,
      unit,
      factor: trimAmount(factor),
    })),
  );

  const savedPrices = new Map(product?.listPrices.map((row) => [row.listId, row]));
  // A price on a list that was switched off stays visible, so saving does not lose it.
  const priceLists = (lists.data ?? []).filter((row) => row.isActive || savedPrices.has(row.id));

  function submit(form: FormData) {
    save.mutate(
      {
        sku: textOf(form, "sku"),
        name: textOf(form, "name"),
        type: textOf(form, "type"),
        categoryId: optionalOf(form, "categoryId"),
        brandId: optionalOf(form, "brandId"),
        sizeId: optionalOf(form, "sizeId"),
        shadeId: optionalOf(form, "shadeId"),
        unitId: textOf(form, "unitId"),
        ...(seesCost && { defaultCost: amountOf(form, "defaultCost") }),
        dealerPrice: amountOf(form, "dealerPrice"),
        mrp: amountOf(form, "mrp"),
        minStock: amountOf(form, "minStock"),
        taxCode: optionalOf(form, "taxCode"),
        isActive: !product || form.has("isActive"),
        units: units.map(({ key }) => ({
          unitId: textOf(form, `unit-${key}`),
          factor: amountOf(form, `factor-${key}`),
        })),
        listPrices: priceLists
          .filter(({ id }) => textOf(form, `price-${id}`))
          .map(({ id }) => ({ listId: id, price: amountOf(form, `price-${id}`) })),
      },
      { onSuccess: () => router.push("/products") },
    );
  }

  return (
    <RecordForm
      listHref="/products"
      editable={editable}
      save={save}
      onSave={submit}
      remove={
        product && {
          ...remove,
          name: product.name,
          onConfirm: (done) => remove.mutate(product.id, { onSuccess: done }),
        }
      }
    >
      <Card title={t("details")}>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <TextField label={t("sku")} name="sku" defaultValue={product?.sku} maxLength={40} autoComplete="off" required />
          <TextField
            label={t("name")}
            name="name"
            defaultValue={product?.name}
            minLength={2}
            maxLength={150}
            autoComplete="off"
            required
            className="xl:col-span-2"
          />
          <SelectField
            label={t("type")}
            name="type"
            defaultValue={product?.type ?? "FINISHED_GOOD"}
            options={itemTypes.map((type) => ({ value: type, label: typeT(type) }))}
          />
          <MasterSelect
            kind="unit"
            label={t("unit")}
            hint={t("unitHint")}
            name="unitId"
            current={product?.unit}
            emptyLabel={t("chooseUnit")}
            required
          />
          <MasterSelect kind="category" label={t("category")} name="categoryId" current={product?.category} />
          <MasterSelect kind="brand" label={t("brand")} name="brandId" current={product?.brand} />
          <MasterSelect kind="size" label={t("size")} name="sizeId" current={product?.size} />
          <MasterSelect kind="shade" label={t("shade")} name="shadeId" current={product?.shade} />
          <TextField label={t("taxCode")} name="taxCode" defaultValue={product?.taxCode ?? ""} maxLength={40} />
          <AmountField
            label={t("minStock")}
            hint={t("minStockHint")}
            name="minStock"
            decimals={4}
            defaultValue={product && trimAmount(product.minStock)}
          />
        </div>
        {product && (
          <div className="mt-4">
            <ActiveField active={product.isActive} />
          </div>
        )}
      </Card>

      <Card title={t("prices")}>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {seesCost && (
            <AmountField
              label={t("cost")}
              hint={t("costHint")}
              name="defaultCost"
              decimals={6}
              defaultValue={product?.defaultCost && trimAmount(product.defaultCost)}
            />
          )}
          <AmountField label={t("dealerPrice")} name="dealerPrice" defaultValue={product?.dealerPrice} />
          <AmountField label={t("mrp")} name="mrp" defaultValue={product?.mrp} />
          {priceLists.map(({ id, name }) => (
            <AmountField
              key={id}
              label={t("listPrice", { list: name })}
              hint={t("listPriceHint")}
              name={`price-${id}`}
              defaultValue={savedPrices.get(id)?.price}
            />
          ))}
        </div>
      </Card>

      <Card title={t("otherUnits")}>
        <p className="mb-4 text-sm text-muted">{t("otherUnitsHint")}</p>
        <div className="space-y-4">
          {units.map(({ key, unit, factor }) => (
            <div key={key} className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
              <MasterSelect
                kind="unit"
                label={t("otherUnit")}
                name={`unit-${key}`}
                current={unit}
                emptyLabel={t("chooseUnit")}
                required
              />
              <AmountField
                label={t("factor")}
                name={`factor-${key}`}
                decimals={6}
                defaultValue={factor}
                required
              />
              {editable && (
                <Button
                  variant="secondary"
                  aria-label={t("removeUnit")}
                  onClick={() => setUnits(units.filter((row) => row.key !== key))}
                >
                  <X aria-hidden className="size-4" />
                </Button>
              )}
            </div>
          ))}
          {editable && units.length < 10 && (
            <Button
              variant="secondary"
              onClick={() =>
                setUnits([
                  ...units,
                  { key: Math.max(-1, ...units.map((row) => row.key)) + 1, unit: null, factor: "" },
                ])
              }
            >
              <Plus aria-hidden className="size-4" />
              {t("addUnit")}
            </Button>
          )}
        </div>
      </Card>
    </RecordForm>
  );
}

function PictureCard({ product }: { product: ProductDetail }) {
  const t = useTranslations("Products");
  const editable = useSession().permissions.includes("products.create");
  const save = useSaveImage(product.id);
  if (!editable && !product.imageId) return null;
  return (
    <Card title={t("picture")}>
      <ImageField
        src={product.imageId && `/api/v1/products/${product.id}/image?v=${product.imageId}`}
        alt={product.name}
        emptyText={t("noPicture")}
        editable={editable}
        pending={save.isPending}
        error={save.error}
        onChange={(file) => save.mutate(file)}
      />
    </Card>
  );
}

function PriceHistory({ id }: { id: string }) {
  const t = useTranslations("Products");
  const kindT = useTranslations("PriceKinds");
  const format = useFormatters();
  const history = usePriceHistory(id);
  const columns: Column<PriceChange>[] = [
    { key: "date", header: t("since"), cell: (row) => format.dateTime(row.createdAt) },
    { key: "kind", header: t("price"), cell: (row) => kindT(row.kind) },
    { key: "by", header: t("changedBy"), cell: (row) => row.changedBy },
    { key: "amount", header: t("amount"), align: "end", cell: (row) => format.money(row.price) },
  ];
  return (
    <Card title={t("history")}>
      <QueryState query={history}>
        {(rows) => (
          <DataTable
            caption={t("history")}
            columns={columns}
            rows={rows}
            rowKey={(row) => row.id}
            emptyText="–"
          />
        )}
      </QueryState>
    </Card>
  );
}

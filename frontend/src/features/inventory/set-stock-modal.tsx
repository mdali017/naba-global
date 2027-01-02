"use client";

import Decimal from "decimal.js";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { AmountField } from "@/components/ui/amount-field";
import { Button } from "@/components/ui/button";
import { FormActions, Modal } from "@/components/ui/modal";
import { TextField } from "@/components/ui/text-field";
import { ItemSelect, type ItemOption } from "@/features/products/item-select";
import { toAmount } from "@/lib/form";
import type { AmountText } from "@/lib/formatters";
import { useNewId } from "@/lib/new-id";
import { useSession } from "@/lib/session-context";
import { useApiErrorText } from "@/lib/use-api-error-text";
import { useFormatters } from "@/lib/use-formatters";
import { type StockRow, useSetStock, useStock } from "./api";

function safeQuantity(raw: string) {
  try {
    const cleaned = toAmount(raw);
    if (!cleaned) return null;
    const value = new Decimal(cleaned);
    return value.isFinite() && value.gte(0) ? value : null;
  } catch {
    return null;
  }
}

export function SetStockModal({
  row,
  onClose,
}: {
  row?: StockRow;
  onClose: () => void;
}) {
  const t = useTranslations("Inventory");
  const productsT = useTranslations("Products");
  const commonT = useTranslations("Common");
  const format = useFormatters();
  const errorText = useApiErrorText();
  const seesCost = useSession().permissions.includes("cost.view");
  const id = useNewId();
  const setStock = useSetStock();

  const [picked, setPicked] = useState<ItemOption | undefined>();
  const [quantity, setQuantity] = useState(row ? String(Number(row.quantity)) : "");
  const [unitCost, setUnitCost] = useState("");
  const [reason, setReason] = useState("");

  // When opened from the header button, fetch the picked product's live stock quantity.
  const lookupParams = new URLSearchParams();
  if (!row && picked) {
    lookupParams.set("search", picked.sku);
  }
  const lookup = useStock(lookupParams);
  const lookedUp = !row && picked ? lookup.data?.rows.find((item) => item.id === picked.id) : undefined;

  const targetId = row?.id ?? picked?.id ?? "";
  const targetName = row?.name ?? picked?.name ?? "";
  const targetUnit = row?.unit ?? picked?.units[0]?.name ?? "";
  const currentDec = row
    ? new Decimal(row.quantity)
    : lookedUp
      ? new Decimal(lookedUp.quantity)
      : new Decimal(0);
  const nextDec = safeQuantity(quantity);
  const diffDec = nextDec ? nextDec.minus(currentDec) : null;
  const previousCost = row?.defaultCost ?? picked?.defaultCost ?? "";
  const showCostField = seesCost && Boolean(targetId) && (diffDec === null || diffDec.gte(0));
  const ready = Boolean(targetId) && nextDec !== null && (row !== undefined || !lookup.isFetching);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!targetId || nextDec === null) return;
    const costCleaned = toAmount(unitCost);
    setStock.mutate(
      {
        id,
        itemId: targetId,
        quantity: nextDec.toString(),
        ...(showCostField && costCleaned ? { unitCost: costCleaned } : {}),
        reason: reason.trim() || t("defaultReason"),
      },
      { onSuccess: onClose },
    );
  }

  return (
    <Modal title={row ? t("setStockFor", { name: row.name }) : t("setStock")} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        {!row && (
          <ItemSelect
            label={productsT("name")}
            types={["FINISHED_GOOD"]}
            value={picked?.id ?? ""}
            onChange={(item) => {
              setPicked(item);
              setQuantity("");
              setUnitCost("");
            }}
          />
        )}

        {targetId && (
          <div className="rounded-lg border border-border bg-background p-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-muted">{t("currentStock")}</span>
              <span className="numeric font-semibold">
                {format.number(currentDec.toFixed(4) as AmountText)} {targetUnit}
              </span>
            </div>
            {diffDec && (
              <div className="mt-1 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
                <span className="text-muted">{t("changePreview")}</span>
                <span
                  className={
                    diffDec.gt(0)
                      ? "numeric font-semibold text-success"
                      : diffDec.lt(0)
                        ? "numeric font-semibold text-danger"
                        : "numeric text-muted"
                  }
                >
                  {diffDec.gt(0) ? "+" : ""}
                  {format.number(diffDec.toFixed(4) as AmountText)} {targetUnit}
                </span>
              </div>
            )}
          </div>
        )}

        <AmountField
          label={targetUnit ? `${t("newQuantity")} (${targetUnit})` : t("newQuantity")}
          value={quantity}
          onChange={(event) => setQuantity(event.target.value)}
          autoFocus={Boolean(row)}
          required
        />

        {showCostField && (
          <AmountField
            label={t("unitCostOptional")}
            hint={
              previousCost && Number(previousCost) > 0
                ? t("unitCostHintWithPrevious", {
                    cost: format.money(previousCost as AmountText),
                  })
                : t("unitCostHint")
            }
            placeholder={
              previousCost && Number(previousCost) > 0
                ? String(Number(previousCost))
                : undefined
            }
            value={unitCost}
            onChange={(event) => setUnitCost(event.target.value)}
          />
        )}

        <TextField
          label={t("noteOptional")}
          placeholder={t("defaultReason")}
          maxLength={300}
          autoComplete="off"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />

        {targetName && nextDec && currentDec.gt(0) && row && new Decimal(row.reserved).gt(nextDec) && (
          <Alert>{t("belowReservedWarning", { reserved: format.number(row.reserved) })}</Alert>
        )}
        {setStock.isError && <Alert>{errorText(setStock.error)}</Alert>}

        <FormActions>
          <Button variant="secondary" onClick={onClose} disabled={setStock.isPending}>
            {commonT("cancel")}
          </Button>
          <Button type="submit" disabled={!ready || setStock.isPending}>
            {commonT("save")}
          </Button>
        </FormActions>
      </form>
    </Modal>
  );
}

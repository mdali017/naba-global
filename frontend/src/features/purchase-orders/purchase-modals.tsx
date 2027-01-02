"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import Decimal from "decimal.js";
import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { LineRows, withKeys } from "@/components/shared/line-rows";
import { Alert } from "@/components/ui/alert";
import { AmountField } from "@/components/ui/amount-field";
import { Button } from "@/components/ui/button";
import { FormActions, Modal } from "@/components/ui/modal";
import { SelectField } from "@/components/ui/select-field";
import { TextAreaField } from "@/components/ui/text-area-field";
import { TextField } from "@/components/ui/text-field";
import { useMasters } from "@/features/masters/api";
import { useMoneyAccounts } from "@/features/money-accounts/api";
import {
  type PaymentMethod,
  paymentMethodNames,
  paymentMethods,
} from "@/features/money-accounts/payment-methods";
import type { ItemType } from "@/features/products/api";
import { ItemSelect, useItems } from "@/features/products/item-select";
import { SupplierSelect } from "@/features/suppliers/supplier-select";
import { api, ApiError } from "@/lib/api-client";
import { today } from "@/lib/dates";
import { toAmount, trimAmount } from "@/lib/form";
import { decimalOf, moneyText, sum } from "@/lib/math";
import { useNewId } from "@/lib/new-id";
import { useSession } from "@/lib/session-context";
import { useApiErrorText } from "@/lib/use-api-error-text";
import { useFormatters } from "@/lib/use-formatters";
import {
  type PurchaseOrder,
  useCreateDirectPurchase,
  usePayPurchase,
} from "./api";

const emptyLine = { itemId: "", unitId: "", quantity: "", unitCost: "" };
/** Ready products (FINISHED_GOOD) are manufactured by the company, so Purchase shows the other types. */
const purchaseItemTypes = ["RAW_MATERIAL", "PACKAGING", "TRADING_GOOD"] as const satisfies readonly ItemType[];

function skuFromName(name: string) {
  const slug = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 34)
    .replace(/-+$/, "");
  return slug || `ITM-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
}

export function NewPurchaseModal({ onClose }: { onClose: () => void }) {
  const t = useTranslations("PurchaseOrders");
  const documentT = useTranslations("Documents");
  const methodT = useTranslations("PaymentMethods");
  const moneyT = useTranslations("Money");
  const paymentsT = useTranslations("Payments");
  const commonT = useTranslations("Common");
  const format = useFormatters();
  const errorText = useApiErrorText();
  const { permissions } = useSession();
  const mayPay = permissions.includes("supplierPayments.create");
  const mayAddItem = permissions.includes("products.create");
  const id = useNewId();
  const create = useCreateDirectPurchase();
  const { data: items = [] } = useItems();
  const { data: moneyAccounts = [] } = useMoneyAccounts(mayPay);

  const [supplierId, setSupplierId] = useState("");
  const [date, setDate] = useState(today());
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [landedCost, setLandedCost] = useState("");
  const [note, setNote] = useState("");
  const [lines, setLines] = useState(() => withKeys([emptyLine]));
  const [quickItemOpen, setQuickItemOpen] = useState(false);

  const [paidNow, setPaidNow] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("CASH");
  const [accountId, setAccountId] = useState("");
  const [reference, setReference] = useState("");

  const lineTotals = lines.map((line) =>
    decimalOf(line.quantity).times(decimalOf(line.unitCost)).toDecimalPlaces(2),
  );
  const goodsTotal = sum(lineTotals);
  const total = goodsTotal.plus(decimalOf(landedCost));
  const paidDecimal = decimalOf(paidNow);
  const due = Decimal.max(total.minus(paidDecimal), 0);

  const isCash = method === "CASH";
  const fittingAccounts = moneyAccounts.filter(
    (account) => account.kind === paymentMethods[method] && account.isActive,
  );
  const resolvedAccountId = fittingAccounts.some((account) => account.id === accountId)
    ? accountId
    : (fittingAccounts[0]?.id ?? "");

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const hasPayment = mayPay && paidDecimal.gt(0);
    create.mutate(
      {
        id,
        supplierId,
        date,
        expectedDate: null,
        invoiceNumber: invoiceNumber.trim() || null,
        landedCost: toAmount(landedCost),
        note: note.trim() || null,
        lines: lines.map((line) => ({
          itemId: line.itemId,
          unitId: line.unitId,
          quantity: toAmount(line.quantity),
          unitCost: toAmount(line.unitCost),
          discount: "0",
          taxRate: "0",
        })),
        payment: hasPayment
          ? {
              amount: toAmount(paidNow),
              method,
              accountId: resolvedAccountId,
              reference: !isCash ? reference.trim() || null : null,
              date,
            }
          : undefined,
      },
      { onSuccess: onClose },
    );
  }

  return (
    <>
    <Modal size="2xl" title={t("newPurchase")} onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-5">
        {create.error && <Alert>{errorText(create.error)}</Alert>}

        <div className="grid gap-4 md:grid-cols-3">
          <SupplierSelect
            value={supplierId}
            onChange={(event) => setSupplierId(event.target.value)}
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
            label={t("invoiceNumber")}
            value={invoiceNumber}
            maxLength={100}
            placeholder={t("optionalHint")}
            onChange={(event) => setInvoiceNumber(event.target.value)}
          />
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">{documentT("items")}</h3>
            {mayAddItem && (
              <Button
                type="button"
                variant="secondary"
                onClick={() => setQuickItemOpen(true)}
                className="min-h-9 px-3 text-xs"
              >
                <Plus aria-hidden className="size-3.5" />
                {t("quickAddItem")}
              </Button>
            )}
          </div>
          <LineRows lines={lines} onChange={setLines} empty={emptyLine}>
            {(line, update) => {
              const units = items.find((item) => item.id === line.itemId)?.units ?? [];
              const index = lines.indexOf(line);
              return (
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
                  <ItemSelect
                    types={purchaseItemTypes}
                    value={line.itemId}
                    onChange={(item) =>
                      update({
                        itemId: item?.id ?? "",
                        unitId: item?.units[0]?.id ?? "",
                        unitCost: line.unitCost || trimAmount(item?.defaultCost ?? ""),
                      })
                    }
                    className="col-span-2 lg:col-span-2"
                  />
                  <SelectField
                    label={documentT("unit")}
                    value={line.unitId}
                    onChange={(event) => update({ unitId: event.target.value })}
                    options={units.map(({ id: unitId, name }) => ({ value: unitId, label: name }))}
                    required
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
                  <p className="self-end pb-2.5 text-right text-sm">
                    <span className="text-muted">{t("lineTotal")}</span>{" "}
                    <strong className="numeric font-semibold">
                      {format.money(moneyText(lineTotals[index]!))}
                    </strong>
                  </p>
                </div>
              );
            }}
          </LineRows>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-4">
            <AmountField
              label={t("landedCost")}
              hint={t("landedCostHint")}
              value={landedCost}
              onChange={(event) => setLandedCost(event.target.value)}
            />
            <TextAreaField
              label={documentT("note")}
              rows={2}
              maxLength={1000}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          </div>

          <div className="space-y-4 rounded-xl border border-border bg-surface-hover/40 p-4">
            <div className="space-y-1.5 text-sm">
              <div className="flex justify-between gap-3">
                <span className="text-muted">{documentT("items")}</span>
                <span className="numeric">{format.money(moneyText(goodsTotal))}</span>
              </div>
              {decimalOf(landedCost).gt(0) && (
                <div className="flex justify-between gap-3">
                  <span className="text-muted">{t("landedCostShort")}</span>
                  <span className="numeric">{format.money(moneyText(decimalOf(landedCost)))}</span>
                </div>
              )}
              <div className="flex justify-between gap-3 border-t border-border pt-2 text-base font-semibold">
                <span>{documentT("total")}</span>
                <span className="numeric">{format.money(moneyText(total))}</span>
              </div>
            </div>

            {mayPay && (
              <div className="space-y-3 border-t border-border pt-3">
                <div className="flex items-end gap-2">
                  <div className="flex-1">
                    <AmountField
                      label={t("paidNow")}
                      hint={t("paidNowHint")}
                      value={paidNow}
                      onChange={(event) => setPaidNow(event.target.value)}
                    />
                  </div>
                  {total.gt(0) && (
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => setPaidNow(total.toFixed(2))}
                      className="mb-5 shrink-0"
                    >
                      {t("fullPaid")}
                    </Button>
                  )}
                </div>

                {paidDecimal.gt(0) && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <SelectField
                      label={t("paymentMethod")}
                      value={method}
                      onChange={(event) => {
                        setMethod(event.target.value as PaymentMethod);
                        setAccountId("");
                      }}
                      options={paymentMethodNames.map((name) => ({
                        value: name,
                        label: methodT(name),
                      }))}
                      required
                    />
                    <SelectField
                      label={paymentsT("account")}
                      hint={fittingAccounts.length === 0 ? moneyT("noAccount") : undefined}
                      value={resolvedAccountId}
                      onChange={(event) => setAccountId(event.target.value)}
                      options={fittingAccounts.map((account) => ({
                        value: account.id,
                        label: account.name,
                      }))}
                      required
                    />
                    {!isCash && (
                      <TextField
                        label={t("reference")}
                        value={reference}
                        maxLength={100}
                        onChange={(event) => setReference(event.target.value)}
                        className="sm:col-span-2"
                      />
                    )}
                  </div>
                )}

                <div className="flex justify-between gap-3 pt-1 text-sm font-semibold">
                  <span>{t("dueColumn")}</span>
                  <span className={due.gt(0) ? "numeric text-danger" : "numeric text-success"}>
                    {format.money(moneyText(due))}
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>

        <FormActions>
          <Button type="button" variant="secondary" onClick={onClose}>
            {commonT("cancel")}
          </Button>
          <Button type="submit" disabled={create.isPending || (paidDecimal.gt(0) && !resolvedAccountId)}>
            {create.isPending ? t("saving") : t("savePurchase")}
          </Button>
        </FormActions>
      </form>
    </Modal>
    {quickItemOpen && (
      <QuickAddPurchaseItemModal
        onClose={() => setQuickItemOpen(false)}
        onCreated={(created) => {
          const entry = {
            itemId: created.id,
            unitId: created.unitId,
            quantity: "",
            unitCost: trimAmount(created.unitCost),
          };
          setLines((prev) => {
            const emptyIndex = prev.findIndex((row) => !row.itemId);
            if (emptyIndex >= 0) {
              return prev.map((row, idx) => (idx === emptyIndex ? { ...row, ...entry } : row));
            }
            return [...prev, ...withKeys([entry])];
          });
          setQuickItemOpen(false);
        }}
      />
    )}
    </>
  );
}

function QuickAddPurchaseItemModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (item: { id: string; unitId: string; unitCost: string }) => void;
}) {
  const t = useTranslations("PurchaseOrders");
  const productsT = useTranslations("Products");
  const typeT = useTranslations("ItemTypes");
  const documentT = useTranslations("Documents");
  const commonT = useTranslations("Common");
  const errorText = useApiErrorText();
  const queryClient = useQueryClient();
  const { data: units = [] } = useMasters("unit");
  const activeUnits = units.filter((unit) => unit.isActive);

  const [name, setName] = useState("");
  const [type, setType] = useState<(typeof purchaseItemTypes)[number]>("RAW_MATERIAL");
  const [unitId, setUnitId] = useState("");
  const [unitCost, setUnitCost] = useState("");
  const [sku, setSku] = useState("");

  const resolvedUnitId = activeUnits.some((unit) => unit.id === unitId)
    ? unitId
    : (activeUnits[0]?.id ?? "");

  const save = useMutation({
    mutationFn: async () => {
      const trimmedName = name.trim();
      const manualSku = sku.trim();
      const makeBody = (skuValue: string) => ({
        sku: skuValue,
        name: trimmedName,
        type,
        categoryId: null,
        brandId: null,
        sizeId: null,
        shadeId: null,
        unitId: resolvedUnitId,
        defaultCost: toAmount(unitCost),
        dealerPrice: "0",
        mrp: "0",
        minStock: "0",
        taxCode: null,
        isActive: true,
        units: [],
        listPrices: [],
      });
      let created: { id: string };
      try {
        created = await api<{ id: string }>("/products", {
          method: "POST",
          body: makeBody(manualSku || skuFromName(trimmedName)),
        });
      } catch (error) {
        if (
          !manualSku &&
          error instanceof ApiError &&
          error.code === "SKU_TAKEN"
        ) {
          const suffix = crypto.randomUUID().slice(0, 4).toUpperCase();
          created = await api<{ id: string }>("/products", {
            method: "POST",
            body: makeBody(`${skuFromName(trimmedName)}-${suffix}`),
          });
        } else {
          throw error;
        }
      }
      await queryClient.refetchQueries({ queryKey: ["products", "options"] });
      await queryClient.invalidateQueries({ queryKey: ["products"] });
      return created;
    },
    onSuccess: (created) => {
      onCreated({ id: created.id, unitId: resolvedUnitId, unitCost: toAmount(unitCost) });
    },
  });

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    event.stopPropagation();
    save.mutate();
  }

  return (
    <Modal title={t("quickAddItemTitle")} onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        {save.error && <Alert>{errorText(save.error)}</Alert>}
        <TextField
          label={productsT("name")}
          value={name}
          maxLength={150}
          onChange={(event) => setName(event.target.value)}
          required
          autoFocus
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            label={productsT("type")}
            value={type}
            onChange={(event) => setType(event.target.value as (typeof purchaseItemTypes)[number])}
            options={purchaseItemTypes.map((value) => ({ value, label: typeT(value) }))}
            required
          />
          <SelectField
            label={documentT("unit")}
            value={resolvedUnitId}
            onChange={(event) => setUnitId(event.target.value)}
            options={activeUnits.map((unit) => ({ value: unit.id, label: unit.name }))}
            required
          />
          <AmountField
            label={t("unitPrice")}
            hint={t("optionalHint")}
            decimals={6}
            value={unitCost}
            onChange={(event) => setUnitCost(event.target.value)}
          />
          <TextField
            label={productsT("sku")}
            hint={t("autoSkuHint")}
            value={sku}
            maxLength={40}
            onChange={(event) => setSku(event.target.value)}
          />
        </div>
        <FormActions>
          <Button type="button" variant="secondary" onClick={onClose}>
            {commonT("cancel")}
          </Button>
          <Button type="submit" disabled={save.isPending || !resolvedUnitId || name.trim().length < 2}>
            {save.isPending ? t("saving") : t("saveItem")}
          </Button>
        </FormActions>
      </form>
    </Modal>
  );
}

export function PayPurchaseModal({
  purchase,
  onClose,
}: {
  purchase: Pick<PurchaseOrder, "id" | "number" | "supplier" | "total" | "paidAmount" | "dueAmount">;
  onClose: () => void;
}) {
  const t = useTranslations("PurchaseOrders");
  const documentT = useTranslations("Documents");
  const methodT = useTranslations("PaymentMethods");
  const moneyT = useTranslations("Money");
  const paymentsT = useTranslations("Payments");
  const commonT = useTranslations("Common");
  const format = useFormatters();
  const errorText = useApiErrorText();
  const payId = useNewId();
  const pay = usePayPurchase();
  const { data: moneyAccounts = [] } = useMoneyAccounts(true);

  const [amount, setAmount] = useState(trimAmount(purchase.dueAmount ?? ""));
  const [date, setDate] = useState(today());
  const [method, setMethod] = useState<PaymentMethod>("CASH");
  const [accountId, setAccountId] = useState("");
  const [reference, setReference] = useState("");

  const isCash = method === "CASH";
  const fittingAccounts = moneyAccounts.filter(
    (account) => account.kind === paymentMethods[method] && account.isActive,
  );
  const resolvedAccountId = fittingAccounts.some((account) => account.id === accountId)
    ? accountId
    : (fittingAccounts[0]?.id ?? "");

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    pay.mutate(
      {
        orderId: purchase.id,
        id: payId,
        amount: toAmount(amount),
        date,
        method,
        accountId: resolvedAccountId,
        reference: !isCash ? reference.trim() || null : null,
      },
      { onSuccess: onClose },
    );
  }

  return (
    <Modal title={t("payFor", { number: purchase.number })} onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        {pay.error && <Alert>{errorText(pay.error)}</Alert>}

        <div className="space-y-1 rounded-xl border border-border bg-surface-hover/40 p-3.5 text-sm">
          <div className="flex justify-between gap-3">
            <span className="text-muted">{documentT("supplier")}</span>
            <span className="font-medium">{purchase.supplier.name}</span>
          </div>
          {purchase.total && (
            <div className="flex justify-between gap-3">
              <span className="text-muted">{documentT("total")}</span>
              <span className="numeric">{format.money(purchase.total)}</span>
            </div>
          )}
          {purchase.paidAmount && (
            <div className="flex justify-between gap-3">
              <span className="text-muted">{t("alreadyPaid")}</span>
              <span className="numeric text-success">{format.money(purchase.paidAmount)}</span>
            </div>
          )}
          {purchase.dueAmount && (
            <div className="flex justify-between gap-3 border-t border-border pt-1.5 font-semibold">
              <span>{t("dueColumn")}</span>
              <span className="numeric text-danger">{format.money(purchase.dueAmount)}</span>
            </div>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <AmountField
            label={t("paidNow")}
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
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
          <SelectField
            label={t("paymentMethod")}
            value={method}
            onChange={(event) => {
              setMethod(event.target.value as PaymentMethod);
              setAccountId("");
            }}
            options={paymentMethodNames.map((name) => ({
              value: name,
              label: methodT(name),
            }))}
            required
          />
          <SelectField
            label={paymentsT("account")}
            hint={fittingAccounts.length === 0 ? moneyT("noAccount") : undefined}
            value={resolvedAccountId}
            onChange={(event) => setAccountId(event.target.value)}
            options={fittingAccounts.map((account) => ({
              value: account.id,
              label: account.name,
            }))}
            required
          />
          {!isCash && (
            <TextField
              label={t("reference")}
              value={reference}
              maxLength={100}
              onChange={(event) => setReference(event.target.value)}
              className="sm:col-span-2"
            />
          )}
        </div>

        <FormActions>
          <Button type="button" variant="secondary" onClick={onClose}>
            {commonT("cancel")}
          </Button>
          <Button
            type="submit"
            disabled={pay.isPending || !resolvedAccountId || !decimalOf(amount).gt(0)}
          >
            {pay.isPending ? t("saving") : t("recordPayment")}
          </Button>
        </FormActions>
      </form>
    </Modal>
  );
}

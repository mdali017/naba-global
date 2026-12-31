"use client";

import clsx from "clsx";
import Decimal from "decimal.js";
import { ChevronDown, Plus, Printer } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { type ReactNode, type SubmitEvent, useId, useMemo, useRef, useState } from "react";
import { DocumentStatusBadge } from "@/components/shared/document-status-badge";
import { FormDialogContext, useFormDialog } from "@/components/shared/form-dialog";
import { LineRows, withKeys } from "@/components/shared/line-rows";
import { PageHeader } from "@/components/shared/page-header";
import { PdfPreviewModal } from "@/components/shared/pdf-preview-modal";
import { QueryState } from "@/components/shared/query-state";
import { RecordForm } from "@/components/shared/record-form";
import { Totals } from "@/components/shared/totals";
import { Alert } from "@/components/ui/alert";
import { AmountField } from "@/components/ui/amount-field";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Modal } from "@/components/ui/modal";
import { SelectField } from "@/components/ui/select-field";
import { TextAreaField } from "@/components/ui/text-area-field";
import { TextField } from "@/components/ui/text-field";
import { useExecutives } from "@/features/dealers/api";
import { DealerSelect, useDealerOptions } from "@/features/dealers/dealer-select";
import { QuickAddDealerModal } from "@/features/dealers/quick-add-dealer";
import { useMoneyAccounts } from "@/features/money-accounts/api";
import {
  type PaymentMethod,
  paymentMethodNames,
  paymentMethods,
} from "@/features/money-accounts/payment-methods";
import { ItemSelect, useItems } from "@/features/products/item-select";
import { today } from "@/lib/dates";
import { toAmount, trimAmount } from "@/lib/form";
import type { AmountText } from "@/lib/formatters";
import { useNewId } from "@/lib/new-id";
import { useSession } from "@/lib/session-context";
import { useApiErrorText } from "@/lib/use-api-error-text";
import { useDebounced } from "@/lib/use-debounced";
import { useFormatters } from "@/lib/use-formatters";
import { type OrderDetail, type OrderInput, ordersApi, type Quote, useQuote } from "./api";

type OrderPreview = { id: string; number: string };

function useOrderSubmit(onDone: (id: string) => void) {
  const id = useNewId();
  const create = ordersApi.useCreate();
  const [preview, setPreview] = useState<OrderPreview | null>(null);

  function submit(input: OrderInput, withInvoice: boolean) {
    create.mutate(
      { ...input, id },
      {
        onSuccess: (created) => {
          if (withInvoice) {
            setPreview(created);
            return;
          }
          onDone(created.id);
        },
      },
    );
  }

  return {
    save: { isPending: create.isPending, error: create.error },
    preview,
    closePreview: () => {
      const doneId = preview?.id ?? id;
      setPreview(null);
      onDone(doneId);
    },
    submit,
  };
}

export function NewOrderPage() {
  const t = useTranslations("Orders");
  const router = useRouter();
  const { save, preview, closePreview, submit } = useOrderSubmit((id) =>
    router.replace(`/orders/${id}`),
  );
  return (
    <>
      <PageHeader title={t("add")} />
      <OrderForm backHref="/orders" save={save} onSave={submit} />
      {preview && (
        <PdfPreviewModal
          title={`${t("orderInvoice")} — ${preview.number}`}
          path={`/orders/${preview.id}/pdf`}
          fileName={`${preview.number}.pdf`}
          onClose={closePreview}
        />
      )}
    </>
  );
}

/** In-page New order modal opened directly from `/orders` without changing the URL. */
export function CreateOrderModal({ onClose }: { onClose: () => void }) {
  const t = useTranslations("Orders");
  const { save, preview, closePreview, submit } = useOrderSubmit(() => onClose());
  if (preview) {
    return (
      <PdfPreviewModal
        title={`${t("orderInvoice")} — ${preview.number}`}
        path={`/orders/${preview.id}/pdf`}
        fileName={`${preview.number}.pdf`}
        onClose={closePreview}
      />
    );
  }
  return (
    <Modal size="2xl" title={t("add")} onClose={onClose}>
      <OrderForm backHref="/orders" save={save} onCancel={onClose} onSave={submit} />
    </Modal>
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
const safeDecimal = (raw: string) => {
  try {
    const value = new Decimal(toAmount(raw));
    return value.isFinite() && value.gte(0) ? value : new Decimal(0);
  } catch {
    return new Decimal(0);
  }
};
const moneyText = (value: Decimal) => value.toFixed(2) as AmountText;
const emptyLine = {
  itemId: "",
  unitId: "",
  quantity: "",
  unitPrice: "",
  isCustomPrice: false,
  discount: "",
};

type OrderFormProps = {
  order?: OrderDetail;
  backHref: string;
  save: { isPending: boolean; error: Error | null };
  onCancel?: () => void;
  onSave: (input: OrderInput, withInvoice: boolean) => void;
};

export function OrderForm({ order, backHref, save, onCancel, onSave }: OrderFormProps) {
  const t = useTranslations("Orders");
  const documentT = useTranslations("Documents");
  const dealersT = useTranslations("Dealers");
  const moneyT = useTranslations("Money");
  const methodT = useTranslations("PaymentMethods");
  const paymentsT = useTranslations("Payments");
  const commonT = useTranslations("Common");
  const format = useFormatters();
  const errorText = useApiErrorText();
  const routeDialog = useFormDialog();
  const formRef = useRef<HTMLFormElement>(null);
  const wantInvoiceRef = useRef(false);
  const [receiptPreview, setReceiptPreview] = useState<{ id: string; number: string } | null>(null);
  const { assignedOnly, permissions } = useSession();
  const mayCollect = !order && permissions.includes("payments.create");
  const mayAddDealer = permissions.includes("dealers.create");
  const { data: items = [] } = useItems();
  // The dealer in the address is only chosen once the list is there.
  const { data: dealers = [], isLoading } = useDealerOptions();
  const { data: executives = [] } = useExecutives();
  const { data: moneyAccounts = [] } = useMoneyAccounts(mayCollect);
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
        isCustomPrice: line.unitPrice !== line.listPrice,
        discount: trimAmount(line.manualDiscount).replace(/^0$/, ""),
      })) ?? [emptyLine],
    ),
  );
  const hasMoreDetails = Boolean(
    order && (order.salesExecutive || order.note),
  );
  const [moreOpen, setMoreOpen] = useState(hasMoreDetails);
  const [quickDealerOpen, setQuickDealerOpen] = useState(false);
  const [discountMode, setDiscountMode] = useState<"AMOUNT" | "PERCENT">("AMOUNT");
  const discountId = useId();
  const discountHintId = `${discountId}-hint`;
  const [payment, setPayment] = useState({
    amount: "",
    method: "CASH" as PaymentMethod,
    accountId: "",
    reference: "",
    chequeDate: "",
    bankName: "",
  });
  const fittingAccounts = moneyAccounts.filter(
    (account) => account.kind === paymentMethods[payment.method] && account.isActive,
  );
  const resolvedAccountId = fittingAccounts.some((account) => account.id === payment.accountId)
    ? payment.accountId
    : (fittingAccounts[0]?.id ?? "");
  const paidDec = safeDecimal(payment.amount);
  const hasPayment = mayCollect && paidDec.gt(0);
  const isCash = payment.method === "CASH";
  const isCheque = payment.method === "CHEQUE";
  const field = (name: keyof typeof head) => ({
    value: head[name],
    onChange: (event: { target: { value: string } }) =>
      setHead({ ...head, [name]: event.target.value }),
  });
  const savedLine = (itemId: string) => order?.lines.find((line) => line.item.id === itemId);
  const dealer = dealers.find((row) => row.id === head.dealerId);

  const preDiscountBase = Decimal.max(
    lines.reduce((acc, line) => {
      const selectedItem = items.find((item) => item.id === line.itemId);
      const saved = savedLine(line.itemId);
      const autoPrice = selectedItem
        ? safeDecimal(selectedItem.dealerPrice)
        : saved
          ? safeDecimal(saved.listPrice)
          : new Decimal(0);
      const unitPriceDec = line.isCustomPrice ? safeDecimal(line.unitPrice) : autoPrice;
      const qtyDec = safeDecimal(line.quantity);
      const grossDec = qtyDec.times(unitPriceDec).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
      return acc.plus(grossDec).minus(safeDecimal(line.discount));
    }, new Decimal(0)),
    0,
  );
  const orderDiscountDec =
    discountMode === "PERCENT"
      ? preDiscountBase
          .times(safeDecimal(head.discount))
          .dividedBy(100)
          .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
      : safeDecimal(head.discount);
  const orderDiscountText =
    discountMode === "PERCENT" ? orderDiscountDec.toFixed(2) : toAmount(head.discount);

  const input: OrderInput = {
    dealerId: head.dealerId,
    salesExecutiveId: head.salesExecutiveId || null,
    date: head.date,
    deliveryDate: head.deliveryDate || null,
    deliveryAddress: head.deliveryAddress.trim() || null,
    paymentDays: head.paymentDays ? Number(toAmount(head.paymentDays)) : null,
    discount: orderDiscountText,
    transportCharge: toAmount(head.transportCharge),
    note: head.note.trim() || null,
    lines: lines.map(({ itemId, unitId, quantity, unitPrice, isCustomPrice, discount }) => ({
      itemId,
      unitId,
      quantity: toAmount(quantity),
      unitPrice: isCustomPrice && unitPrice ? toAmount(unitPrice) : null,
      discount: toAmount(discount),
    })),
  };
  const isComplete =
    Boolean(input.dealerId && input.date) &&
    input.lines.every((line) => line.itemId && line.unitId && Number(line.quantity) > 0);
  // As text, so it only changes when something in it does.
  const liveKey = isComplete ? JSON.stringify({ ...input, note: null }) : "";
  const asked = useDebounced(liveKey);
  const quote = useQuote(asked ? (JSON.parse(asked) as OrderInput) : null);
  const priced = isComplete && !quote.isError ? quote.data : undefined;
  const quoteFresh = Boolean(priced && !quote.isFetching && asked === liveKey);
  const mayLineDiscount = Boolean(priced?.discountEnabled || lines.some((line) => line.discount));

  const lineMathByKey = new Map(
    lines.map((line) => {
      const selectedItem = items.find((item) => item.id === line.itemId);
      const serverLine = priced?.lines.find((row) => row.itemId === line.itemId);
      const autoUnitPrice = serverLine
        ? safeDecimal(serverLine.listPrice)
        : selectedItem
          ? safeDecimal(selectedItem.dealerPrice)
          : new Decimal(0);
      const unitPriceDec = line.isCustomPrice ? safeDecimal(line.unitPrice) : autoUnitPrice;
      const qtyDec = safeDecimal(line.quantity);
      const grossDec = qtyDec.times(unitPriceDec).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
      const discountDec = safeDecimal(line.discount);
      return [
        line.key,
        { qtyDec, unitPriceDec, grossDec, discountDec, hasValue: qtyDec.gt(0) && unitPriceDec.gt(0) },
      ];
    }),
  );
  const lineMathList = [...lineMathByKey.values()];
  const liveHasAny = lineMathList.some((entry) => entry.hasValue);
  const liveGrossDec = lineMathList.reduce((acc, entry) => acc.plus(entry.grossDec), new Decimal(0));
  const liveLineDiscountDec = lineMathList.reduce(
    (acc, entry) => acc.plus(entry.discountDec),
    new Decimal(0),
  );
  const liveDiscountDec = liveLineDiscountDec.plus(orderDiscountDec);
  const liveTransportDec = safeDecimal(head.transportCharge);
  const liveTotalDec = Decimal.max(liveGrossDec.minus(liveDiscountDec), 0).plus(liveTransportDec);

  const shownGross = quoteFresh
    ? new Decimal(priced!.grossAmount)
    : liveHasAny
      ? liveGrossDec
      : null;
  const shownDiscount = quoteFresh
    ? new Decimal(priced!.discountAmount)
    : liveHasAny || liveDiscountDec.gt(0)
      ? liveDiscountDec
      : null;
  const shownTransport = quoteFresh ? new Decimal(priced!.transportCharge) : liveTransportDec;
  const totalDec = quoteFresh ? new Decimal(priced!.total) : liveHasAny ? liveTotalDec : null;
  const existingPayments = order?.payments ?? [];
  const existingPaidDec = existingPayments
    .filter((entry) => entry.status === "POSTED")
    .reduce((acc, entry) => acc.plus(entry.amount), new Decimal(0));
  const appliedPaidDec = order
    ? existingPaidDec
    : hasPayment && !isCheque
      ? paidDec
      : new Decimal(0);
  const dueDec = totalDec ? Decimal.max(totalDec.minus(appliedPaidDec), 0) : null;
  const advanceDec = totalDec && appliedPaidDec.gt(totalDec) ? appliedPaidDec.minus(totalDec) : null;
  const showPaidSummary = mayCollect || Boolean(order && existingPayments.length > 0);
  const submitInput: OrderInput = hasPayment
    ? {
        ...input,
        payment: {
          amount: toAmount(payment.amount),
          method: payment.method,
          accountId: resolvedAccountId,
          reference: !isCash ? payment.reference.trim() || null : null,
          chequeDate: isCheque ? payment.chequeDate || null : null,
          bankName: isCheque ? payment.bankName.trim() || null : null,
        },
      }
    : input;

  const discountHints = [
    ...(priced && priced.rules.length > 0 ? [priced.rules.join(", ")] : []),
    ...(discountMode === "PERCENT" && orderDiscountDec.gt(0)
      ? [`= ${format.money(moneyText(orderDiscountDec))}`]
      : []),
  ];
  const discountHint = discountHints.length > 0 ? discountHints.join(" · ") : undefined;
  const discountField = (
    <div className="space-y-1.5">
      <label htmlFor={discountId} className="block text-sm font-medium">
        {t("discount")}
      </label>
      <div className="flex items-stretch gap-1.5">
        <input
          id={discountId}
          inputMode="decimal"
          pattern="[0-9০-৯,]{1,16}(\.[0-9০-৯]{1,2})?"
          autoComplete="off"
          aria-describedby={discountHint ? discountHintId : undefined}
          placeholder={discountMode === "PERCENT" ? "0–100" : undefined}
          value={head.discount}
          onChange={(event) => setHead({ ...head, discount: event.target.value })}
          className="min-h-11 min-w-0 flex-1 rounded-lg border border-field-border bg-surface px-3 text-base sm:text-sm"
        />
        <div
          role="group"
          aria-label={t("discountMode")}
          className="inline-flex shrink-0 overflow-hidden rounded-lg border border-field-border bg-surface"
        >
          {(["AMOUNT", "PERCENT"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              aria-pressed={discountMode === mode}
              onClick={() => {
                if (mode === discountMode) return;
                setDiscountMode(mode);
                setHead({ ...head, discount: "" });
              }}
              className={clsx(
                "min-h-11 min-w-11 px-2.5 text-sm font-semibold transition-colors",
                discountMode === mode
                  ? "bg-primary text-on-primary"
                  : "text-muted hover:bg-surface-hover hover:text-text",
              )}
            >
              {mode === "AMOUNT" ? "৳" : "%"}
            </button>
          ))}
        </div>
      </div>
      {discountHint && (
        <p id={discountHintId} className="text-sm text-muted">
          {discountHint}
        </p>
      )}
    </div>
  );

  const inModal = Boolean(onCancel || routeDialog);
  const closeDialog = onCancel ?? routeDialog?.close;
  const editDialogState = useMemo(
    () => (onCancel ? { titleId: discountId, close: onCancel } : undefined),
    [onCancel, discountId],
  );
  const paymentReady =
    !hasPayment || (Boolean(resolvedAccountId) && (!isCheque || Boolean(payment.reference.trim())));
  const canSubmit = isComplete && paymentReady;

  function submitNew(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    onSave(submitInput, wantInvoiceRef.current);
  }

  function wrapForm(content: ReactNode) {
    if (order) {
      const form = (
        <RecordForm
          listHref={backHref}
          editable
          ready={!isLoading && canSubmit}
          save={save}
          onSave={() => onSave(submitInput, false)}
        >
          {content}
        </RecordForm>
      );
      return editDialogState ? (
        <FormDialogContext value={editDialogState}>{form}</FormDialogContext>
      ) : (
        form
      );
    }
    return (
      <form ref={formRef} onSubmit={submitNew} className="space-y-4">
        <fieldset className="min-w-0 space-y-4">{content}</fieldset>
        <div
          className={
            inModal
              ? "sticky -bottom-4 z-10 -mx-4 -mb-4 space-y-3 border-t border-border bg-surface px-4 py-3 sm:-bottom-6 sm:-mx-6 sm:-mb-6 sm:px-6"
              : "space-y-3"
          }
        >
          {save.error && <Alert>{errorText(save.error)}</Alert>}
          <div className="grid grid-cols-1 gap-2 sm:flex sm:items-center sm:justify-end">
            {closeDialog ? (
              <Button variant="secondary" onClick={closeDialog} disabled={save.isPending}>
                {commonT("cancel")}
              </Button>
            ) : (
              <ButtonLink variant="secondary" href={backHref}>
                {commonT("cancel")}
              </ButtonLink>
            )}
            <Button
              variant="secondary"
              disabled={!canSubmit || save.isPending || isLoading}
              onClick={() => {
                wantInvoiceRef.current = true;
                formRef.current?.requestSubmit();
              }}
            >
              <Printer aria-hidden className="size-4 shrink-0" />
              {t("createAndInvoice")}
            </Button>
            <Button
              disabled={!canSubmit || save.isPending || isLoading}
              onClick={() => {
                wantInvoiceRef.current = false;
                formRef.current?.requestSubmit();
              }}
            >
              {save.isPending ? t("creating") : t("createOrder")}
            </Button>
          </div>
        </div>
      </form>
    );
  }

  return (
    <>
    {wrapForm(
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_21rem] xl:grid-cols-[minmax(0,1fr)_23rem]">
        <div className="min-w-0 space-y-4">
          <Card title={documentT("details")}>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="flex items-end gap-1.5">
                <DealerSelect
                  current={order?.dealer}
                  {...field("dealerId")}
                  className="min-w-0 flex-1"
                />
                {mayAddDealer && (
                  <button
                    type="button"
                    onClick={() => setQuickDealerOpen(true)}
                    aria-label={t("quickAddDealer")}
                    title={t("quickAddDealer")}
                    className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg border border-field-border bg-surface text-text transition-colors hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    <Plus aria-hidden className="size-4" />
                  </button>
                )}
              </div>
              <TextField
                label={t("deliveryDate")}
                type="date"
                min={head.date}
                {...field("deliveryDate")}
              />
              <TextAreaField
                label={dealersT("deliveryAddress")}
                hint={t("addressHint")}
                rows={1}
                maxLength={500}
                {...field("deliveryAddress")}
                className="md:col-span-2"
              />
            </div>
          </Card>

          <Card title={t("products")}>
            <LineRows lines={lines} onChange={setLines} empty={emptyLine} addLabel={t("addProduct")}>
              {(line, update) => {
                const saved = savedLine(line.itemId);
                const selectedItem = items.find((item) => item.id === line.itemId);
                const units = selectedItem?.units ?? (saved ? [saved.unit] : []);
                const price = priced?.lines.find((row) => row.itemId === line.itemId);
                const autoPrice = price
                  ? trimAmount(price.listPrice)
                  : selectedItem && Number(selectedItem.dealerPrice) > 0
                    ? trimAmount(selectedItem.dealerPrice)
                    : "";
                const shownPrice = line.isCustomPrice ? line.unitPrice : autoPrice;
                const listHint = price
                  ? format.money(price.listPrice)
                  : selectedItem && Number(selectedItem.dealerPrice) > 0
                    ? format.money(selectedItem.dealerPrice)
                    : null;
                const lineCalc = lineMathByKey.get(line.key);
                return (
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
                    <ItemSelect
                      label={t("product")}
                      emptyLabel={t("chooseProduct")}
                      types={sellable}
                      current={saved?.item}
                      value={line.itemId}
                      onChange={(item) =>
                        update({
                          itemId: item?.id ?? "",
                          unitId: item?.units[0]?.id ?? "",
                          unitPrice: "",
                          isCustomPrice: false,
                        })
                      }
                      className="col-span-2 sm:col-span-4"
                    />
                    <SelectField
                      label={documentT("unit")}
                      value={line.unitId}
                      onChange={(event) =>
                        update({ unitId: event.target.value, unitPrice: "", isCustomPrice: false })
                      }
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
                      className="sm:col-span-2"
                    />
                    <AmountField
                      label={t("unitPrice")}
                      hint={listHint ? t("listPrice", { price: listHint }) : undefined}
                      placeholder={t("fromList")}
                      value={shownPrice}
                      onChange={(event) =>
                        update({
                          unitPrice: event.target.value,
                          isCustomPrice: true,
                        })
                      }
                      className="sm:col-span-2"
                    />
                    {mayLineDiscount && (
                      <AmountField
                        label={t("discount")}
                        hint={price && price.rules.length > 0 ? price.rules.join(", ") : undefined}
                        value={line.discount}
                        onChange={(event) => update({ discount: event.target.value })}
                        className="col-span-2 sm:col-span-2"
                      />
                    )}
                    <p
                      className={`col-span-2 self-center text-right text-sm sm:pt-6 ${
                        mayLineDiscount ? "sm:col-span-6" : "sm:col-span-2"
                      }`}
                    >
                      <span className="text-muted">{t("lineTotal")}</span>{" "}
                      <strong className="numeric font-semibold">
                        {lineCalc?.hasValue ? format.money(moneyText(lineCalc.grossDec)) : "–"}
                      </strong>
                    </p>
                  </div>
                );
              }}
            </LineRows>
          </Card>

          {order && existingPayments.length > 0 && (
            <Card title={t("orderPayments")}>
              <div className="space-y-2.5">
                <p className="text-xs text-muted">{t("paidLockedHint")}</p>
                <div className="divide-y divide-border rounded-lg border border-border bg-background">
                  {existingPayments.map((entry) => {
                    const printable =
                      entry.status === "POSTED" || entry.status === "PENDING_CLEARANCE";
                    return (
                      <div
                        key={entry.id}
                        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm"
                      >
                        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="font-medium">{entry.number}</span>
                          <span className="text-xs text-muted">
                            {format.date(entry.date)} · {methodT(entry.method)}
                          </span>
                          <DocumentStatusBadge status={entry.status} />
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="numeric font-semibold">
                            {format.money(entry.amount)}
                          </span>
                          {printable && (
                            <Button
                              variant="secondary"
                              onClick={() =>
                                setReceiptPreview({ id: entry.id, number: entry.number })
                              }
                              className="min-h-9 px-2.5 text-xs"
                            >
                              <Printer aria-hidden className="size-3.5 shrink-0" />
                              {t("paymentInvoice")}
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </Card>
          )}

          {mayCollect && (
            <Card title={t("paymentSection")}>
              <div className="grid gap-4 sm:grid-cols-2">
                <AmountField
                  label={t("paidNow")}
                  value={payment.amount}
                  onChange={(event) => setPayment({ ...payment, amount: event.target.value })}
                />
                {discountField}
                {hasPayment && (
                  <>
                    <SelectField
                      label={moneyT("method")}
                      value={payment.method}
                      onChange={(event) =>
                        setPayment({
                          ...payment,
                          method: event.target.value as PaymentMethod,
                          accountId: "",
                          reference: event.target.value === "CASH" ? "" : payment.reference,
                        })
                      }
                      options={paymentMethodNames.map((name) => ({
                        value: name,
                        label: methodT(name),
                      }))}
                    />
                    <SelectField
                      label={paymentsT("account")}
                      hint={fittingAccounts.length === 0 ? moneyT("noAccount") : undefined}
                      value={resolvedAccountId}
                      onChange={(event) => setPayment({ ...payment, accountId: event.target.value })}
                      options={fittingAccounts.map(({ id, name }) => ({ value: id, label: name }))}
                      required
                    />
                    {!isCash && (
                      <TextField
                        label={moneyT(isCheque ? "chequeNumber" : "reference")}
                        maxLength={100}
                        autoComplete="off"
                        value={payment.reference}
                        onChange={(event) => setPayment({ ...payment, reference: event.target.value })}
                        required={isCheque}
                      />
                    )}
                    {isCheque && (
                      <>
                        <TextField
                          label={paymentsT("chequeDate")}
                          type="date"
                          value={payment.chequeDate}
                          onChange={(event) =>
                            setPayment({ ...payment, chequeDate: event.target.value })
                          }
                        />
                        <TextField
                          label={paymentsT("bankName")}
                          maxLength={100}
                          autoComplete="off"
                          value={payment.bankName}
                          onChange={(event) =>
                            setPayment({ ...payment, bankName: event.target.value })
                          }
                        />
                      </>
                    )}
                  </>
                )}
              </div>
              {hasPayment && isCheque && (
                <p className="mt-3 text-sm text-warning">{t("chequePendingNote")}</p>
              )}
            </Card>
          )}

          <details
            open={moreOpen}
            onToggle={(event) => setMoreOpen(event.currentTarget.open)}
            className="group min-w-0 rounded-xl border border-border bg-surface"
          >
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-4 py-3 select-none hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-primary sm:px-5 [&::-webkit-details-marker]:hidden">
              <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                <span className="font-semibold">{t("moreDetails")}</span>
                <span className="text-sm text-muted">
                  {t(assignedOnly ? "moreDetailsHintSales" : "moreDetailsHint")}
                </span>
              </div>
              <ChevronDown
                aria-hidden
                className="size-5 shrink-0 text-muted transition-transform group-open:rotate-180"
              />
            </summary>
            <div className="border-t border-border p-4 sm:p-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField
                  label={documentT("date")}
                  type="date"
                  max={today()}
                  {...field("date")}
                  required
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
                    className="sm:col-span-2"
                  />
                )}
                <TextAreaField
                  label={documentT("note")}
                  rows={2}
                  maxLength={1000}
                  {...field("note")}
                  className="sm:col-span-2"
                />
              </div>
            </div>
          </details>
        </div>

        <aside className="min-w-0 space-y-4 lg:sticky lg:top-16">
          <Card title={t("summary")}>
            <div className="space-y-4">
              <div className="grid gap-3">
                <AmountField label={t("transport")} {...field("transportCharge")} />
                {!mayCollect && discountField}
              </div>

              <dl className="space-y-2 border-t border-border pt-4 text-sm">
                <SummaryRow
                  label={t("totalAmount")}
                  value={shownGross ? format.money(moneyText(shownGross)) : "–"}
                />
                <SummaryRow
                  label={t("discount")}
                  value={
                    shownDiscount
                      ? shownDiscount.gt(0)
                        ? `− ${format.money(moneyText(shownDiscount))}`
                        : format.money(0)
                      : "–"
                  }
                />
                {quoteFresh && priced?.vatEnabled && (
                  <SummaryRow
                    label={t(priced.pricesIncludeVat ? "taxInside" : "tax")}
                    value={format.money(priced.taxAmount)}
                  />
                )}
                {shownTransport.gt(0) && (
                  <SummaryRow label={t("transport")} value={format.money(moneyText(shownTransport))} />
                )}
              </dl>

              <div className="space-y-2.5 border-t border-border pt-3">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-sm font-semibold">{t("grandTotal")}</span>
                  <span className="numeric text-lg font-semibold">
                    {totalDec ? format.money(moneyText(totalDec)) : "–"}
                  </span>
                </div>
                {showPaidSummary && (
                  <>
                    <SummaryRow
                      label={order ? t("paidSoFar") : t("paidNow")}
                      value={
                        appliedPaidDec.gt(0)
                          ? `− ${format.money(moneyText(appliedPaidDec))}`
                          : format.money(0)
                      }
                      tone={appliedPaidDec.gt(0) ? "success" : "muted"}
                    />
                    <div className="flex items-baseline justify-between gap-3 rounded-lg border border-border bg-background px-3 py-2.5">
                      <span className="text-sm font-semibold">{t("dueAmount")}</span>
                      <span className="numeric text-base font-semibold">
                        {dueDec ? format.money(moneyText(dueDec)) : "–"}
                      </span>
                    </div>
                    {advanceDec && (
                      <SummaryRow
                        label={t("advanceAmount")}
                        value={format.money(moneyText(advanceDec))}
                        tone="success"
                      />
                    )}
                  </>
                )}
              </div>

              {quote.isError && isComplete ? (
                <Alert>{errorText(quote.error)}</Alert>
              ) : (
                !totalDec && <p className="text-xs text-muted">{t("totalsHint")}</p>
              )}
            </div>
          </Card>
        </aside>
      </div>
    )}
    {quickDealerOpen && (
      <QuickAddDealerModal
        onClose={() => setQuickDealerOpen(false)}
        onCreated={(created) => {
          setHead((prev) => ({
            ...prev,
            dealerId: created.id,
            deliveryAddress: prev.deliveryAddress || created.address || "",
          }));
          setQuickDealerOpen(false);
        }}
      />
    )}
    {receiptPreview && (
      <PdfPreviewModal
        title={`${t("receiptLabel")} — ${receiptPreview.number}`}
        path={`/payments/${receiptPreview.id}/pdf`}
        fileName={`${receiptPreview.number}.pdf`}
        onClose={() => setReceiptPreview(null)}
      />
    )}
    </>
  );
}

function SummaryRow({
  label,
  value,
  tone = "default",
}: {
  label: string;
  value: string;
  tone?: "default" | "muted" | "success";
}) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-sm">
      <dt className="text-muted">{label}</dt>
      <dd
        className={`numeric font-medium ${
          tone === "success" ? "text-success" : tone === "muted" ? "text-muted" : ""
        }`}
      >
        {value}
      </dd>
    </div>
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

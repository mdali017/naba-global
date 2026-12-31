"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import Decimal from "decimal.js";
import { Printer } from "lucide-react";
import { useTranslations } from "next-intl";
import { type FormEvent, useRef, useState } from "react";
import { type Column, DataTable } from "@/components/shared/data-table";
import { DocumentStatusBadge } from "@/components/shared/document-status-badge";
import { Facts } from "@/components/shared/facts";
import { OpenLink } from "@/components/shared/open-link";
import { PdfPreviewModal } from "@/components/shared/pdf-preview-modal";
import { PrintButton } from "@/components/shared/print-button";
import { QueryState } from "@/components/shared/query-state";
import { TwoLines } from "@/components/shared/two-lines";
import { Alert } from "@/components/ui/alert";
import { AmountField } from "@/components/ui/amount-field";
import { Button, ButtonLink } from "@/components/ui/button";
import { FormActions, Modal } from "@/components/ui/modal";
import { SelectField } from "@/components/ui/select-field";
import { TextField } from "@/components/ui/text-field";
import { useMoneyAccounts } from "@/features/money-accounts/api";
import {
  type PaymentMethod,
  paymentMethodNames,
  paymentMethods,
} from "@/features/money-accounts/payment-methods";
import { api } from "@/lib/api-client";
import { today } from "@/lib/dates";
import { toAmount } from "@/lib/form";
import type { AmountText } from "@/lib/formatters";
import { useNewId } from "@/lib/new-id";
import { useSession } from "@/lib/session-context";
import { useApiErrorText } from "@/lib/use-api-error-text";
import { useFormatters } from "@/lib/use-formatters";
import { type Order, type OrderDetail, type OrderLine, ordersApi } from "./api";
import { OrderForm, OrderTotals } from "./order-form";
import { OrderStatusBadge } from "./order-status-badge";

const moneyText = (value: Decimal) => value.toFixed(2) as AmountText;

function safeDecimal(raw: string) {
  try {
    const value = new Decimal(toAmount(raw));
    return value.isFinite() && value.gte(0) ? value : new Decimal(0);
  } catch {
    return new Decimal(0);
  }
}

function paidAndDue(order: OrderDetail) {
  const paid = order.payments
    .filter((entry) => entry.status === "POSTED")
    .reduce((acc, entry) => acc.plus(entry.amount), new Decimal(0));
  const due = Decimal.max(new Decimal(order.total).minus(paid), 0);
  return { paid, due };
}

export function ViewOrderModal({
  id,
  onClose,
  onEdit,
  onPayment,
}: {
  id: string;
  onClose: () => void;
  onEdit?: (order: Order) => void;
  onPayment?: (order: Order) => void;
}) {
  const t = useTranslations("Orders");
  const documentT = useTranslations("Documents");
  const salesT = useTranslations("Sales");
  const dealersT = useTranslations("Dealers");
  const usersT = useTranslations("Users");
  const commonT = useTranslations("Common");
  const methodT = useTranslations("PaymentMethods");
  const format = useFormatters();
  const { permissions } = useSession();
  const orderQuery = ordersApi.useOne(id);
  const [receiptPreview, setReceiptPreview] = useState<{ id: string; number: string } | null>(null);
  const may = (permission: string) => permissions.includes(permission);

  return (
    <>
    <Modal size="xl" title={orderQuery.data?.number ?? t("order")} onClose={onClose}>
      <QueryState query={orderQuery}>
        {(order) => {
          const { paid, due } = paidAndDue(order);
          const withVat = order.lines.some((line) => Number(line.taxRate) > 0);
          const withDiscount = Number(order.discountAmount) > 0;
          const prints = [
            { label: t("orderInvoice"), path: `/orders/${order.id}/pdf`, name: order.number },
            ...(may("payments.view")
              ? order.payments
                  .filter((p) => p.status === "POSTED" || p.status === "PENDING_CLEARANCE")
                  .map((p) => ({
                    label: `${t("receiptLabel")} (${p.number})`,
                    path: `/payments/${p.id}/pdf`,
                    name: p.number,
                  }))
              : []),
          ];
          const columns: Column<OrderLine>[] = [
            {
              key: "item",
              header: t("product"),
              cell: ({ item }) => <TwoLines first={item.name} second={item.sku} />,
            },
            {
              key: "quantity",
              header: documentT("quantity"),
              align: "end",
              cell: (row) => `${format.number(row.quantity)} ${row.unit.name}`,
            },
            {
              key: "price",
              header: t("unitPrice"),
              align: "end",
              cell: (row) => format.money(row.unitPrice),
            },
          ];
          if (withDiscount) {
            columns.push({
              key: "discount",
              header: t("discount"),
              align: "end",
              cell: (row) => format.money(row.discountAmount),
            });
          }
          if (withVat) {
            columns.push({
              key: "tax",
              header: t("tax"),
              align: "end",
              cell: (row) => format.money(row.taxAmount),
            });
          }
          columns.push({
            key: "net",
            header: withVat ? t("net") : t("amount"),
            align: "end",
            cell: (row) => format.money(row.netAmount),
          });

          return (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <OrderStatusBadge status={order.displayStatus} />
                <div className="flex flex-wrap items-center gap-2">
                  <PrintButton prints={prints} />
                  {onPayment && order.displayStatus === "PROCESSING" && (
                    <Button variant="secondary" onClick={() => onPayment(order)}>
                      {t("recordPayment")}
                    </Button>
                  )}
                  {onEdit && order.status === "DRAFT" && order.displayStatus !== "CANCELLED" && (
                    <Button variant="secondary" onClick={() => onEdit(order)}>
                      {commonT("edit")}
                    </Button>
                  )}
                  <ButtonLink variant="secondary" href={`/orders/${order.id}`}>
                    {commonT("open")}
                  </ButtonLink>
                </div>
              </div>

              <div className="rounded-xl border border-border bg-surface p-4">
                <Facts
                  items={[
                    [salesT("dealer"), order.dealer.name],
                    [documentT("date"), format.date(order.date)],
                    [t("deliveryDate"), order.deliveryDate && format.date(order.deliveryDate)],
                    [dealersT("deliveryAddress"), order.deliveryAddress],
                    [t("paymentDays"), format.number(order.paymentDays)],
                    [documentT("note"), order.note],
                  ]}
                />
              </div>

              <div className="rounded-xl border border-border bg-surface p-4">
                <DataTable
                  caption={t("products")}
                  columns={columns}
                  rows={order.lines}
                  rowKey={(row) => row.id}
                />
                <div className="mt-4 ml-auto max-w-sm space-y-2 border-t border-border pt-4">
                  <OrderTotals amounts={order} withVat={withVat} />
                  {paid.gt(0) && (
                    <div className="space-y-1 border-t border-border pt-2 text-sm">
                      <div className="flex justify-between gap-3">
                        <span className="text-muted">{t("paidSoFar")}</span>
                        <span className="numeric font-medium text-success">
                          − {format.money(moneyText(paid))}
                        </span>
                      </div>
                      <div className="flex justify-between gap-3 font-semibold">
                        <span>{t("dueAmount")}</span>
                        <span className="numeric">{format.money(moneyText(due))}</span>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {order.payments.length > 0 && (
                <div className="rounded-xl border border-border bg-surface p-4">
                  <h3 className="mb-3 font-semibold">{t("orderPayments")}</h3>
                  <DataTable
                    caption={t("orderPayments")}
                    columns={[
                      { key: "number", header: documentT("number"), cell: (row) => row.number },
                      { key: "date", header: documentT("date"), cell: (row) => format.date(row.date) },
                      { key: "method", header: t("paymentSection"), cell: (row) => methodT(row.method) },
                      {
                        key: "amount",
                        header: t("amount"),
                        align: "end",
                        cell: (row) => format.money(row.amount),
                      },
                      {
                        key: "status",
                        header: usersT("status"),
                        cell: (row) => <DocumentStatusBadge status={row.status} />,
                      },
                      {
                        key: "actions",
                        header: usersT("actions"),
                        align: "end",
                        cell: (row) => (
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {(row.status === "POSTED" || row.status === "PENDING_CLEARANCE") && (
                              <Button
                                variant="secondary"
                                onClick={() => setReceiptPreview({ id: row.id, number: row.number })}
                                className="min-h-9 px-2.5 text-xs"
                              >
                                <Printer aria-hidden className="size-3.5 shrink-0" />
                                {t("paymentInvoice")}
                              </Button>
                            )}
                            <OpenLink href={`/payments/${row.id}`} name={row.number} />
                          </div>
                        ),
                      },
                    ]}
                    rows={order.payments}
                    rowKey={(row) => row.id}
                  />
                </div>
              )}

              <FormActions>
                <Button variant="secondary" onClick={onClose}>
                  {commonT("close")}
                </Button>
              </FormActions>
            </div>
          );
        }}
      </QueryState>
    </Modal>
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

export function EditOrderModal({ id, onClose }: { id: string; onClose: () => void }) {
  const t = useTranslations("Documents");
  const orderQuery = ordersApi.useOne(id);
  const update = ordersApi.useUpdate(id);

  return (
    <Modal
      size="2xl"
      title={t("editNumber", { number: orderQuery.data?.number ?? "" })}
      onClose={onClose}
    >
      <QueryState query={orderQuery}>
        {(data) => (
          <OrderForm
            order={data}
            backHref="/orders"
            save={update}
            onCancel={onClose}
            onSave={(input) => update.mutate(input, { onSuccess: onClose })}
          />
        )}
      </QueryState>
    </Modal>
  );
}

export function OrderPaymentModal({ id, onClose }: { id: string; onClose: () => void }) {
  const t = useTranslations("Orders");
  const moneyT = useTranslations("Money");
  const methodT = useTranslations("PaymentMethods");
  const paymentsT = useTranslations("Payments");
  const documentT = useTranslations("Documents");
  const commonT = useTranslations("Common");
  const format = useFormatters();
  const errorText = useApiErrorText();
  const queryClient = useQueryClient();
  const { permissions } = useSession();
  const mayPost = permissions.includes("payments.post");
  const orderQuery = ordersApi.useOne(id);
  const { data: moneyAccounts = [] } = useMoneyAccounts(true);
  const paymentId = useNewId();
  const formRef = useRef<HTMLFormElement>(null);
  const wantInvoiceRef = useRef(false);
  const [preview, setPreview] = useState<{ id: string; number: string } | null>(null);

  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("CASH");
  const [accountId, setAccountId] = useState("");
  const [reference, setReference] = useState("");
  const [chequeDate, setChequeDate] = useState("");
  const [bankName, setBankName] = useState("");
  const [date, setDate] = useState(today());

  const isCash = method === "CASH";
  const isCheque = method === "CHEQUE";
  const fittingAccounts = moneyAccounts.filter(
    (account) => account.kind === paymentMethods[method] && account.isActive,
  );
  const resolvedAccountId = fittingAccounts.some((account) => account.id === accountId)
    ? accountId
    : (fittingAccounts[0]?.id ?? "");

  const save = useMutation({
    mutationFn: async ({
      order,
      withInvoice,
    }: {
      order: OrderDetail;
      withInvoice: boolean;
    }) => {
      const created = await api<{ id: string; number: string }>("/payments", {
        method: "POST",
        body: {
          id: paymentId,
          dealerId: order.dealer.id,
          date,
          amount: toAmount(amount),
          method,
          accountId: resolvedAccountId,
          reference: !isCash ? reference.trim() || null : null,
          chequeDate: isCheque ? chequeDate || null : null,
          bankName: isCheque ? bankName.trim() || null : null,
          note: `Order ${order.number}`,
        },
      });
      if (mayPost) {
        await api(`/payments/${paymentId}/post`, { method: "POST", body: {} });
      }
      return { created, openPreview: withInvoice && mayPost };
    },
    onSuccess: ({ created, openPreview }) => {
      void queryClient.invalidateQueries();
      if (openPreview) {
        setPreview(created);
        return;
      }
      onClose();
    },
  });

  function submit(event: FormEvent<HTMLFormElement>, order: OrderDetail) {
    event.preventDefault();
    save.mutate({ order, withInvoice: wantInvoiceRef.current });
  }

  if (preview) {
    return (
      <PdfPreviewModal
        title={`${t("receiptLabel")} — ${preview.number}`}
        path={`/payments/${preview.id}/pdf`}
        fileName={`${preview.number}.pdf`}
        onClose={onClose}
      />
    );
  }

  return (
    <Modal
      title={t("recordPaymentFor", { number: orderQuery.data?.number ?? "" })}
      onClose={onClose}
    >
      <QueryState query={orderQuery}>
        {(order) => {
          const { paid } = paidAndDue(order);
          const discountDec = new Decimal(order.discountAmount);
          const typedDec = safeDecimal(amount);
          const appliedDec = !isCheque ? typedDec : new Decimal(0);
          const nextPaid = paid.plus(appliedDec);
          const nextDue = Decimal.max(new Decimal(order.total).minus(nextPaid), 0);
          const advance = nextPaid.gt(order.total) ? nextPaid.minus(order.total) : null;
          const ready =
            typedDec.gt(0) &&
            Boolean(resolvedAccountId) &&
            (!isCheque || Boolean(reference.trim()));
          return (
            <form ref={formRef} onSubmit={(event) => submit(event, order)} className="space-y-4">
              <div className="space-y-2 rounded-lg border border-border bg-background p-3 text-sm">
                {discountDec.gt(0) && (
                  <dl className="space-y-1 border-b border-border pb-2 text-xs">
                    <div className="flex justify-between gap-2">
                      <dt className="text-muted">{t("totalAmount")}</dt>
                      <dd className="numeric font-medium">{format.money(order.grossAmount)}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-muted">{t("discount")}</dt>
                      <dd className="numeric font-medium">
                        − {format.money(order.discountAmount)}
                      </dd>
                    </div>
                  </dl>
                )}
                <dl className="grid grid-cols-3 gap-2">
                  <div>
                    <dt className="text-xs text-muted">{t("grandTotal")}</dt>
                    <dd className="numeric font-semibold">{format.money(order.total)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">{t("paidSoFar")}</dt>
                    <dd className="numeric font-medium text-success">
                      {format.money(moneyText(nextPaid))}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">{t("dueAmount")}</dt>
                    <dd className="numeric font-semibold">{format.money(moneyText(nextDue))}</dd>
                  </div>
                </dl>
                {advance && (
                  <p className="text-xs font-medium text-success">
                    {t("advanceAmount")}: {format.money(moneyText(advance))}
                  </p>
                )}
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <AmountField
                  label={t("amount")}
                  hint={`${t("dueAmount")}: ${format.money(moneyText(nextDue))}`}
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  autoFocus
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
                  label={moneyT("method")}
                  value={method}
                  onChange={(event) => {
                    const next = event.target.value as PaymentMethod;
                    setMethod(next);
                    setAccountId("");
                    if (next === "CASH") setReference("");
                  }}
                  options={paymentMethodNames.map((name) => ({
                    value: name,
                    label: methodT(name),
                  }))}
                />
                <SelectField
                  label={paymentsT("account")}
                  hint={fittingAccounts.length === 0 ? moneyT("noAccount") : undefined}
                  value={resolvedAccountId}
                  onChange={(event) => setAccountId(event.target.value)}
                  options={fittingAccounts.map(({ id: accId, name }) => ({
                    value: accId,
                    label: name,
                  }))}
                  required
                />
                {!isCash && (
                  <TextField
                    label={moneyT(isCheque ? "chequeNumber" : "reference")}
                    maxLength={100}
                    autoComplete="off"
                    value={reference}
                    onChange={(event) => setReference(event.target.value)}
                    required={isCheque}
                    className="sm:col-span-2"
                  />
                )}
                {isCheque && (
                  <>
                    <TextField
                      label={paymentsT("chequeDate")}
                      type="date"
                      value={chequeDate}
                      onChange={(event) => setChequeDate(event.target.value)}
                    />
                    <TextField
                      label={paymentsT("bankName")}
                      maxLength={100}
                      autoComplete="off"
                      value={bankName}
                      onChange={(event) => setBankName(event.target.value)}
                    />
                  </>
                )}
              </div>

              {isCheque && <p className="text-sm text-warning">{t("chequePendingNote")}</p>}
              {save.isError && <Alert>{errorText(save.error)}</Alert>}
              <FormActions>
                <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
                  {commonT("cancel")}
                </Button>
                {mayPost && (
                  <Button
                    variant="secondary"
                    disabled={!ready || save.isPending}
                    onClick={() => {
                      wantInvoiceRef.current = true;
                      formRef.current?.requestSubmit();
                    }}
                  >
                    <Printer aria-hidden className="size-4 shrink-0" />
                    {t("saveAndInvoice")}
                  </Button>
                )}
                <Button
                  disabled={!ready || save.isPending}
                  onClick={() => {
                    wantInvoiceRef.current = false;
                    formRef.current?.requestSubmit();
                  }}
                >
                  {commonT("save")}
                </Button>
              </FormActions>
            </form>
          );
        }}
      </QueryState>
    </Modal>
  );
}

export function CancelOrderModal({
  order,
  onClose,
}: {
  order: Order;
  onClose: () => void;
}) {
  const t = useTranslations("Orders");
  const commonT = useTranslations("Common");
  const errorText = useApiErrorText();
  const act = ordersApi.useAct(order.id);
  const [reason, setReason] = useState("");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    act.mutate({ path: "cancel", body: { reason: reason.trim() } }, { onSuccess: onClose });
  }

  return (
    <Modal title={t("cancelOrderTitle", { number: order.number })} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm">{t("cancelText")}</p>
        <TextField
          label={t("cancelReason")}
          minLength={3}
          maxLength={300}
          autoComplete="off"
          autoFocus
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          required
        />
        {act.isError && <Alert>{errorText(act.error)}</Alert>}
        <FormActions>
          <Button variant="secondary" onClick={onClose} disabled={act.isPending}>
            {commonT("cancel")}
          </Button>
          <Button
            type="submit"
            variant="danger"
            disabled={reason.trim().length < 3 || act.isPending}
          >
            {commonT("delete")}
          </Button>
        </FormActions>
      </form>
    </Modal>
  );
}

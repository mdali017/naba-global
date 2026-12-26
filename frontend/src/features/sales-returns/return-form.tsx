"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { MessagePage } from "@/components/shared/message-page";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { RecordForm } from "@/components/shared/record-form";
import { AmountField } from "@/components/ui/amount-field";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { TextField } from "@/components/ui/text-field";
import { type InvoiceDetail, invoicesApi } from "@/features/invoices/api";
import { today } from "@/lib/dates";
import { amountOf, textOf, trimAmount } from "@/lib/form";
import { useNewId } from "@/lib/new-id";
import { useFormatters } from "@/lib/use-formatters";
import { type SalesReturnDetail, type SalesReturnInput, salesReturnsApi } from "./api";

export function NewReturnPage() {
  const t = useTranslations("SalesReturns");
  const navT = useTranslations("Nav");
  const invoiceId = useSearchParams().get("invoice");
  return (
    <>
      <PageHeader title={t("add")} />
      {invoiceId ? (
        <NewReturn invoiceId={invoiceId} />
      ) : (
        <MessagePage
          title={t("add")}
          text={t("hint")}
          action={
            <ButtonLink variant="secondary" href="/invoices">
              {navT("invoices")}
            </ButtonLink>
          }
        />
      )}
    </>
  );
}

function NewReturn({ invoiceId }: { invoiceId: string }) {
  const router = useRouter();
  const id = useNewId();
  const invoice = invoicesApi.useOne(invoiceId);
  const create = salesReturnsApi.useCreate();
  return (
    <QueryState query={invoice}>
      {(data) => (
        <ReturnForm
          invoice={data}
          backHref={`/invoices/${invoiceId}`}
          save={create}
          onSave={(input) =>
            create.mutate({ ...input, id }, { onSuccess: () => router.replace(`/returns/${id}`) })
          }
        />
      )}
    </QueryState>
  );
}

export function EditReturnPage({ id }: { id: string }) {
  const t = useTranslations("Documents");
  const row = salesReturnsApi.useOne(id);
  return (
    <>
      <PageHeader title={t("editNumber", { number: row.data?.number ?? "" })} />
      <QueryState query={row}>{(data) => <EditReturn row={data} />}</QueryState>
    </>
  );
}

function EditReturn({ row }: { row: SalesReturnDetail }) {
  const router = useRouter();
  const invoice = invoicesApi.useOne(row.invoice.id);
  const update = salesReturnsApi.useUpdate(row.id);
  const href = `/returns/${row.id}`;
  return (
    <QueryState query={invoice}>
      {(data) => (
        <ReturnForm
          invoice={data}
          row={row}
          backHref={href}
          save={update}
          onSave={(input) => update.mutate(input, { onSuccess: () => router.replace(href) })}
        />
      )}
    </QueryState>
  );
}

type ReturnFormProps = {
  invoice: InvoiceDetail;
  row?: SalesReturnDetail;
  backHref: string;
  save: { isPending: boolean; error: Error | null };
  onSave: (input: SalesReturnInput) => void;
};

function ReturnForm({ invoice, row, backHref, save, onSave }: ReturnFormProps) {
  const t = useTranslations("SalesReturns");
  const documentT = useTranslations("Documents");
  const invoicesT = useTranslations("Invoices");
  const format = useFormatters();
  const lines = invoice.lines.filter((line) => Number(line.returnable) > 0);

  function submit(form: FormData) {
    onSave({
      invoiceId: invoice.id,
      date: textOf(form, "date"),
      reason: textOf(form, "reason"),
      lines: lines
        .map(({ id }) => ({
          invoiceLineId: id,
          good: amountOf(form, `good-${id}`),
          damaged: amountOf(form, `damaged-${id}`),
        }))
        .filter((line) => Number(line.good) + Number(line.damaged) > 0),
    });
  }

  return (
    <RecordForm listHref={backHref} editable save={save} onSave={submit}>
      <Card title={`${invoicesT("invoice")}: ${invoice.number}, ${invoice.dealerName}`}>
        <div className="grid gap-4 md:grid-cols-2">
          <TextField
            label={documentT("date")}
            name="date"
            type="date"
            min={invoice.date}
            max={today()}
            defaultValue={row?.date ?? today()}
            required
          />
          <TextField
            label={documentT("reason")}
            name="reason"
            minLength={3}
            maxLength={300}
            autoComplete="off"
            defaultValue={row?.reason}
            required
          />
        </div>
      </Card>
      <Card title={documentT("items")}>
        <p className="mb-4 max-w-2xl text-sm text-muted">{t("linesHint")}</p>
        <div className="space-y-3">
          {lines.map(({ id, name, sku, unitName, returnable }) => {
            const saved = row?.lines.find((line) => line.invoiceLineId === id);
            const field = (key: "good" | "damaged") => (
              <AmountField
                label={t(key)}
                name={`${key}-${id}`}
                decimals={4}
                defaultValue={saved && trimAmount(saved[key]).replace(/^0$/, "")}
              />
            );
            return (
              <div
                key={id}
                role="group"
                aria-label={name}
                className="grid items-end gap-3 rounded-lg border border-border p-3 sm:grid-cols-[1fr_20rem]"
              >
                <div>
                  <p className="font-medium">{name}</p>
                  <p className="text-sm text-muted">
                    {t("mayComeBack", {
                      sku,
                      quantity: `${format.number(returnable)} ${unitName}`,
                    })}
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {field("good")}
                  {field("damaged")}
                </div>
              </div>
            );
          })}
        </div>
      </Card>
    </RecordForm>
  );
}

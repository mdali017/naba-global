"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { LineRows, withKeys } from "@/components/shared/line-rows";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { RecordForm } from "@/components/shared/record-form";
import { Totals } from "@/components/shared/totals";
import { AmountField } from "@/components/ui/amount-field";
import { Card } from "@/components/ui/card";
import { SelectField } from "@/components/ui/select-field";
import { TextAreaField } from "@/components/ui/text-area-field";
import { TextField } from "@/components/ui/text-field";
import { today } from "@/lib/dates";
import { amountOf, optionalOf, textOf, toAmount, trimAmount } from "@/lib/form";
import { decimalOf, moneyText, sum } from "@/lib/math";
import { useNewId } from "@/lib/new-id";
import { useFormatters } from "@/lib/use-formatters";
import {
  type Account,
  entriesApi,
  type EntryDetail,
  type EntryInput,
  type EntryType,
  entryTypes,
  moneyComesIn,
  otherGroups,
  useAccountName,
  useChart,
} from "./api";

export function NewEntryPage() {
  const t = useTranslations("Accounts");
  const router = useRouter();
  const id = useNewId();
  const create = entriesApi.useCreate();
  return (
    <>
      <PageHeader title={t("add")} />
      <EntryForm
        backHref="/accounts"
        save={create}
        onSave={(input) =>
          create.mutate({ ...input, id }, { onSuccess: () => router.replace(`/accounts/${id}`) })
        }
      />
    </>
  );
}

export function EditEntryPage({ id }: { id: string }) {
  const t = useTranslations("Documents");
  const router = useRouter();
  const entry = entriesApi.useOne(id);
  const update = entriesApi.useUpdate(id);
  const href = `/accounts/${id}`;
  return (
    <>
      <PageHeader title={t("editNumber", { number: entry.data?.number ?? "" })} />
      <QueryState query={entry}>
        {(data) => (
          <EntryForm
            entry={data}
            backHref={href}
            save={update}
            onSave={(input) => update.mutate(input, { onSuccess: () => router.replace(href) })}
          />
        )}
      </QueryState>
    </>
  );
}

type EntryFormProps = {
  entry?: EntryDetail;
  backHref: string;
  save: { isPending: boolean; error: Error | null };
  onSave: (input: EntryInput) => void;
};

/** The accounts are there from the start, because the first fitting one is chosen for you. */
function EntryForm(props: EntryFormProps) {
  const chart = useChart();
  return <QueryState query={chart}>{(data) => <Fields {...props} chart={data} />}</QueryState>;
}

const emptyLine = { accountId: "", debit: "", credit: "" };

function Fields(props: EntryFormProps & { chart: Account[] }) {
  const { entry, backHref, save, onSave, chart } = props;
  const t = useTranslations("Accounts");
  const typeT = useTranslations("EntryTypes");
  const otherT = useTranslations("EntrySides");
  const documentT = useTranslations("Documents");
  const moneyT = useTranslations("Money");
  const format = useFormatters();
  const accountName = useAccountName();
  const [type, setType] = useState<EntryType>(entry?.type ?? "EXPENSE");
  const [lines, setLines] = useState(() =>
    withKeys(
      entry?.type === "JOURNAL"
        ? entry.lines.map(({ account, debit, credit }) => ({
            accountId: account.id,
            debit: trimAmount(debit).replace(/^0$/, ""),
            credit: trimAmount(credit).replace(/^0$/, ""),
          }))
        : [emptyLine, emptyLine],
    ),
  );
  const isJournal = type === "JOURNAL";
  const comesIn = moneyComesIn.includes(type);
  // The debit line is the first one, see the API.
  const [moneyLine, otherLine] = comesIn ? [0, 1] : [1, 0];
  const saved = entry && entry.type === type && !isJournal ? entry.lines : undefined;
  const optionsOf = (groups: Account["group"][], current?: string) =>
    chart
      .filter((row) => groups.includes(row.group) && (row.isActive || row.id === current))
      .map((row) => ({ value: row.id, label: accountName(row) }));
  const money = optionsOf(["money"], saved?.[moneyLine]?.account.id);
  const others = isJournal ? [] : optionsOf(otherGroups[type], saved?.[otherLine]?.account.id);
  // The usual account is chosen for you, but only when there is no doubt which one it is.
  const usual = isJournal ? [] : optionsOf(otherGroups[type].slice(0, 1));
  const byHand = chart.filter((row) => row.group !== "control" && row.isActive);
  const [debit, credit] = [
    sum(lines.map((line) => decimalOf(line.debit))),
    sum(lines.map((line) => decimalOf(line.credit))),
  ];

  function submit(form: FormData) {
    const head = {
      date: textOf(form, "date"),
      title: textOf(form, "title"),
      reference: optionalOf(form, "reference"),
      note: optionalOf(form, "note"),
    };
    onSave(
      isJournal
        ? {
            type,
            ...head,
            lines: lines.map((line) => ({
              accountId: line.accountId,
              debit: toAmount(line.debit),
              credit: toAmount(line.credit),
            })),
          }
        : {
            type,
            ...head,
            amount: amountOf(form, "amount"),
            accountId: textOf(form, "accountId"),
            otherAccountId: optionalOf(form, "otherAccountId"),
          },
    );
  }

  return (
    <RecordForm listHref={backHref} editable save={save} onSave={submit}>
      <Card title={documentT("details")}>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <SelectField
            label={t("type")}
            hint={t(`hints.${type}`)}
            value={type}
            onChange={(event) => setType(event.target.value as EntryType)}
            options={entryTypes.map((name) => ({ value: name, label: typeT(name) }))}
          />
          <TextField
            label={documentT("date")}
            name="date"
            type="date"
            max={today()}
            defaultValue={entry?.date ?? today()}
            required
          />
          <TextField
            label={t(type === "ASSET" ? "assetName" : "what")}
            name="title"
            minLength={2}
            maxLength={150}
            autoComplete="off"
            defaultValue={entry?.title}
            required
          />
          {!isJournal && (
            <>
              <AmountField
                label={t("amount")}
                name="amount"
                defaultValue={trimAmount(entry?.amount ?? "")}
                required
              />
              <SelectField
                key={`money-${type}`}
                label={t(comesIn ? "receivedIn" : "paidFrom")}
                name="accountId"
                defaultValue={saved?.[moneyLine]?.account.id ?? money[0]?.value}
                options={money}
                required
              />
              {type !== "OPENING" && (
                <SelectField
                  key={`other-${type}`}
                  label={otherT(type)}
                  hint={others.length < 2 ? t("moreAccounts") : undefined}
                  name="otherAccountId"
                  defaultValue={
                    saved?.[otherLine]?.account.id ?? (usual.length === 1 ? usual[0]?.value : "")
                  }
                  options={[{ value: "", label: "–" }, ...others]}
                  required
                />
              )}
            </>
          )}
          <TextField
            label={moneyT("reference")}
            name="reference"
            maxLength={100}
            autoComplete="off"
            defaultValue={entry?.reference ?? ""}
          />
          <TextAreaField
            label={documentT("note")}
            name="note"
            rows={2}
            maxLength={1000}
            defaultValue={entry?.note ?? ""}
            className="md:col-span-2"
          />
        </div>
      </Card>
      {isJournal && (
        <Card title={t("lines")}>
          <LineRows lines={lines} onChange={setLines} empty={emptyLine}>
            {(line, update) => (
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <SelectField
                  label={t("account")}
                  value={line.accountId}
                  onChange={(event) => update({ accountId: event.target.value })}
                  options={[
                    { value: "", label: "–" },
                    ...byHand.map((row) => ({
                      value: row.id,
                      label: `${row.code} ${accountName(row)}`,
                    })),
                  ]}
                  required
                  className="col-span-2"
                />
                <AmountField
                  label={t("debit")}
                  value={line.debit}
                  onChange={(event) => update({ debit: event.target.value, credit: "" })}
                />
                <AmountField
                  label={t("credit")}
                  value={line.credit}
                  onChange={(event) => update({ credit: event.target.value, debit: "" })}
                />
              </div>
            )}
          </LineRows>
          <div className="mt-4 ml-auto max-w-sm">
            <Totals
              rows={[
                [t("debit"), format.money(moneyText(debit))],
                [t("credit"), format.money(moneyText(credit))],
              ]}
              total={[t("difference"), format.money(moneyText(debit.minus(credit).abs()))]}
            />
          </div>
        </Card>
      )}
    </RecordForm>
  );
}

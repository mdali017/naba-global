"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { type SubmitEvent, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { AmountField } from "@/components/ui/amount-field";
import { Button } from "@/components/ui/button";
import { FormActions, Modal } from "@/components/ui/modal";
import { SelectField } from "@/components/ui/select-field";
import { TextField } from "@/components/ui/text-field";
import { api } from "@/lib/api-client";
import { today } from "@/lib/dates";
import { amountOf, textOf } from "@/lib/form";
import type { AmountText } from "@/lib/formatters";
import { useApiErrorText } from "@/lib/use-api-error-text";

export type Party = "dealers" | "suppliers";

/** Amount, kind and date. An advance is a negative balance for the API. */
export function OpeningFields({ party, opening }: { party: Party; opening?: Opening | null }) {
  const t = useTranslations("Opening");
  return (
    <>
      <SelectField
        label={t("kind")}
        name="openingKind"
        defaultValue={opening?.amount.startsWith("-") ? "advance" : "due"}
        options={[
          { value: "due", label: t(`${party}.due`) },
          { value: "advance", label: t(`${party}.advance`) },
        ]}
      />
      <AmountField
        label={t("amount")}
        name="openingAmount"
        defaultValue={opening?.amount.replace("-", "")}
      />
      <TextField
        label={t("date")}
        name="openingDate"
        type="date"
        defaultValue={opening?.date ?? today()}
        required
      />
    </>
  );
}

export function readOpening(form: FormData) {
  const amount = amountOf(form, "openingAmount");
  const isAdvance = form.get("openingKind") === "advance" && Number(amount) !== 0;
  return { amount: isAdvance ? `-${amount}` : amount, date: textOf(form, "openingDate") };
}

type Opening = { amount: AmountText; date: string };
type OpeningBalanceProps = { party: Party; id: string; opening: Opening | null };

/** Button and dialog to enter an opening balance later, or to correct it. */
export function OpeningBalance({ party, id, opening }: OpeningBalanceProps) {
  const t = useTranslations("Opening");
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        {t(opening ? "correct" : "enter")}
      </Button>
      {open && (
        <OpeningDialog party={party} id={id} opening={opening} onClose={() => setOpen(false)} />
      )}
    </>
  );
}

function OpeningDialog({
  party,
  id,
  opening,
  onClose,
}: OpeningBalanceProps & { onClose: () => void }) {
  const t = useTranslations("Opening");
  const commonT = useTranslations("Common");
  const errorText = useApiErrorText();
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: (body: object) => api(`/${party}/${id}/opening-balance`, { method: "POST", body }),
    meta: { success: "saved" },
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: [party] });
      onClose();
    },
  });

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    save.mutate({ ...readOpening(form), reason: textOf(form, "reason") || undefined });
  }

  return (
    <Modal title={t(opening ? "correct" : "enter")} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        {opening && <p className="text-sm">{t("correctText")}</p>}
        <OpeningFields party={party} opening={opening} />
        {opening && (
          <TextField label={t("reason")} name="reason" minLength={3} maxLength={300} required />
        )}
        {save.isError && <Alert>{errorText(save.error)}</Alert>}
        <FormActions>
          <Button variant="secondary" onClick={onClose}>
            {commonT("cancel")}
          </Button>
          <Button type="submit" disabled={save.isPending}>
            {commonT(save.isPending ? "saving" : "save")}
          </Button>
        </FormActions>
      </form>
    </Modal>
  );
}

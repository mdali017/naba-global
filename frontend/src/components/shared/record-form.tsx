"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { type ReactNode, type SubmitEvent, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FormActions, Modal } from "@/components/ui/modal";
import { useApiErrorText } from "@/lib/use-api-error-text";
import { FormFooter } from "./form-footer";

type Action = { isPending: boolean; error: Error | null };

type RecordFormProps = {
  listHref: string;
  editable: boolean;
  /** False while something the form needs is still loading, so nothing half is saved. */
  ready?: boolean;
  save: Action;
  onSave: (form: FormData) => void;
  /** Leave out for a new record. */
  remove?: Action & { name: string; onConfirm: (done: () => void) => void };
  children: ReactNode;
};

/** A page with one record: its fields, and save, cancel and delete at the end. */
export function RecordForm(props: RecordFormProps) {
  const { listHref, editable, ready = true, save, onSave, remove, children } = props;
  const t = useTranslations("Common");
  const errorText = useApiErrorText();
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    onSave(new FormData(event.currentTarget));
  }

  return (
    <>
      <form onSubmit={submit} className="space-y-4">
        <fieldset disabled={!editable} className="min-w-0 space-y-4">
          {children}
        </fieldset>
        <FormFooter
          listHref={listHref}
          editable={editable}
          ready={ready}
          save={save}
          onDelete={editable && remove ? () => setConfirming(true) : undefined}
        />
      </form>

      {confirming && remove && (
        <Modal
          title={t("deleteTitle", { name: remove.name })}
          onClose={() => setConfirming(false)}
        >
          <div className="space-y-4">
            <p className="text-sm">{t("deleteText")}</p>
            {remove.error && <Alert>{errorText(remove.error)}</Alert>}
            <FormActions>
              <Button variant="secondary" onClick={() => setConfirming(false)}>
                {t("cancel")}
              </Button>
              <Button
                variant="danger"
                disabled={remove.isPending}
                onClick={() => remove.onConfirm(() => router.replace(listHref))}
              >
                {t("delete")}
              </Button>
            </FormActions>
          </div>
        </Modal>
      )}
    </>
  );
}

"use client";

import { useTranslations } from "next-intl";
import { Alert } from "@/components/ui/alert";
import { Button, ButtonLink } from "@/components/ui/button";
import { FormActions } from "@/components/ui/modal";
import { useBackHref } from "@/lib/back-context";
import { useApiErrorText } from "@/lib/use-api-error-text";
import { useFormDialog } from "./form-dialog";

type FormFooterProps = {
  listHref: string;
  editable: boolean;
  /** False while the form cannot be saved yet. */
  ready?: boolean;
  save: { isPending: boolean; error: Error | null };
  /** Opens the question whether to delete the record. Leave out when it cannot be deleted. */
  onDelete?: () => void;
  /** "Delete" when left out. */
  deleteLabel?: string;
};

/** Save, cancel and delete at the end of a form. In a dialog they stay in sight. */
export function FormFooter(props: FormFooterProps) {
  const { listHref, editable, ready = true, save, onDelete, deleteLabel } = props;
  const t = useTranslations("Common");
  const errorText = useApiErrorText();
  const dialog = useFormDialog();
  const back = useBackHref();
  const leaveText = t(editable ? "cancel" : "back");

  const error = save.error && <Alert>{errorText(save.error)}</Alert>;
  const buttons = (
    <>
      {dialog ? (
        <Button variant="secondary" onClick={dialog.close}>
          {leaveText}
        </Button>
      ) : (
        <ButtonLink variant="secondary" href={back ?? listHref}>
          {leaveText}
        </ButtonLink>
      )}
      {editable && (
        <Button type="submit" disabled={save.isPending || !ready}>
          {t(save.isPending ? "saving" : "save")}
        </Button>
      )}
    </>
  );

  if (dialog) {
    return (
      <div className="sticky -bottom-4 z-10 -mx-4 -mb-4 space-y-3 border-t border-border bg-surface px-4 py-3 sm:-bottom-6 sm:-mx-6 sm:-mb-6 sm:px-6">
        {error}
        <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">{buttons}</div>
      </div>
    );
  }

  return (
    <>
      {error}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
        <div className="flex flex-col">
          {onDelete && (
            <Button variant="danger" onClick={onDelete}>
              {deleteLabel ?? t("delete")}
            </Button>
          )}
        </div>
        <FormActions>{buttons}</FormActions>
      </div>
    </>
  );
}

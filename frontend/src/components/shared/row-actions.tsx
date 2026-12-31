"use client";

import { Eye, Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FormActions, Modal } from "@/components/ui/modal";
import { useApiErrorText } from "@/lib/use-api-error-text";

const iconButtonBase =
  "inline-flex size-11 shrink-0 items-center justify-center rounded-lg border border-border bg-surface transition-colors disabled:opacity-60 lg:size-9";
const iconButtonClass = `${iconButtonBase} text-text hover:bg-surface-hover`;
const dangerIconButtonClass = `${iconButtonBase} text-danger hover:bg-danger-soft`;

type RowActionsProps = {
  name: string;
  onView?: () => void;
  viewHref?: string;
  onEdit?: () => void;
  editHref?: string | null;
  extra?: ReactNode;
  onDelete?: () => void;
};

/** Icon buttons at the end of a table row: view, edit, optional extra, and delete. */
export function RowActions({
  name,
  onView,
  viewHref,
  onEdit,
  editHref,
  extra,
  onDelete,
}: RowActionsProps) {
  const t = useTranslations("Common");
  return (
    <div className="inline-flex items-center justify-end gap-1.5">
      {onView ? (
        <button
          type="button"
          className={iconButtonClass}
          aria-label={t("viewRecord", { name })}
          title={t("view")}
          onClick={onView}
        >
          <Eye aria-hidden className="size-4" />
        </button>
      ) : (
        viewHref && (
          <Link
            href={viewHref}
            className={iconButtonClass}
            aria-label={t("viewRecord", { name })}
            title={t("view")}
          >
            <Eye aria-hidden className="size-4" />
          </Link>
        )
      )}
      {onEdit ? (
        <button
          type="button"
          className={iconButtonClass}
          aria-label={t("editRecord", { name })}
          title={t("edit")}
          onClick={onEdit}
        >
          <Pencil aria-hidden className="size-4" />
        </button>
      ) : (
        editHref && (
          <Link
            href={editHref}
            className={iconButtonClass}
            aria-label={t("editRecord", { name })}
            title={t("edit")}
          >
            <Pencil aria-hidden className="size-4" />
          </Link>
        )
      )}
      {extra}
      {onDelete && (
        <button
          type="button"
          className={dangerIconButtonClass}
          aria-label={t("deleteRecord", { name })}
          title={t("delete")}
          onClick={onDelete}
        >
          <Trash2 aria-hidden className="size-4" />
        </button>
      )}
    </div>
  );
}

type DeleteRecordModalProps = {
  name: string;
  remove: { isPending: boolean; error: Error | null };
  onClose: () => void;
  onConfirm: () => void;
};

/** Confirmation dialog for deleting an unused master record from a list. */
export function DeleteRecordModal({ name, remove, onClose, onConfirm }: DeleteRecordModalProps) {
  const t = useTranslations("Common");
  const errorText = useApiErrorText();
  return (
    <Modal title={t("deleteTitle", { name })} onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm">{t("deleteText")}</p>
        {remove.error && <Alert>{errorText(remove.error)}</Alert>}
        <FormActions>
          <Button variant="secondary" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button variant="danger" disabled={remove.isPending} onClick={onConfirm}>
            {t("delete")}
          </Button>
        </FormActions>
      </div>
    </Modal>
  );
}

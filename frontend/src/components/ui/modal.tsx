"use client";

import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useId, useLayoutEffect, useRef } from "react";

type ModalProps = { title: string; onClose: () => void; children: ReactNode };

/**
 * Open for as long as it is rendered. A native dialog handles focus and the Esc key.
 * A click beside it does nothing, so a half-filled form is not lost by accident.
 */
export function Modal({ title, onClose, children }: ModalProps) {
  const t = useTranslations("Common");
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);

  // A layout effect, so closing runs while the dialog is still in the page and focus
  // returns to the button that opened it.
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      // React runs effects twice in development, so the event can arrive after reopening.
      onClose={() => !dialogRef.current?.open && onClose()}
      className="modal m-auto max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-lg overflow-y-auto rounded-xl border border-border bg-surface text-text"
    >
      <div className="flex items-start justify-between gap-2 pt-3 pr-2 pl-4 sm:pt-4 sm:pr-3 sm:pl-6">
        <h2 id={titleId} className="min-w-0 py-2 text-lg font-semibold wrap-anywhere">
          {title}
        </h2>
        <button
          type="button"
          aria-label={t("close")}
          onClick={() => dialogRef.current?.close()}
          className="grid size-11 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-hover hover:text-text"
        >
          <X aria-hidden className="size-5" />
        </button>
      </div>
      <div className="px-4 pt-2 pb-4 sm:px-6 sm:pb-6">{children}</div>
    </dialog>
  );
}

/** Buttons at the end of a dialog or form: the main one first on phones, last on wider screens. */
export function FormActions({ children }: { children: ReactNode }) {
  return <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">{children}</div>;
}

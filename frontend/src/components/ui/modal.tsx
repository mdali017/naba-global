"use client";

import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useId, useLayoutEffect, useRef } from "react";

const sizes = {
  md: "m-auto max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-lg rounded-xl bg-surface",
  xl: "m-auto max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-4xl rounded-xl bg-surface",
  "2xl":
    "m-0 h-dvh max-h-none w-screen max-w-none bg-background sm:m-auto sm:h-auto sm:max-h-[calc(100dvh-3rem)] sm:w-[calc(100vw-3rem)] sm:max-w-6xl sm:rounded-xl",
};
type ModalProps = {
  title: string;
  size?: keyof typeof sizes;
  onClose: () => void;
  children: ReactNode;
};

/**
 * Open for as long as it is rendered. A native dialog handles focus and the Esc key.
 * A click beside it does nothing, so a half-filled form is not lost by accident.
 */
export function Modal({ title, size = "md", onClose, children }: ModalProps) {
  const t = useTranslations("Common");
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const mounted = useRef(false);

  // A layout effect, so closing runs while the dialog is still in the page and focus
  // returns to the button that opened it.
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    mounted.current = true;
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      mounted.current = false;
      if (dialog?.open) dialog.close();
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      // React runs effects twice in development, so the event can arrive after reopening.
      onClose={() => mounted.current && dialogRef.current?.open === false && onClose()}
      className={`modal ${sizes[size]} overflow-y-auto border border-border px-4 pb-4 text-text sm:px-6 sm:pb-6`}
    >
      <div
        className={`sticky top-0 z-10 -mx-4 flex items-center justify-between gap-2 bg-surface pr-2 pl-4 sm:-mx-6 sm:pr-3 sm:pl-6 ${
          size === "2xl"
            ? "mb-4 border-b border-border py-2 sm:mb-6"
            : "mb-2 items-start pt-3 sm:pt-4"
        }`}
      >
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
      {children}
    </dialog>
  );
}

/** Buttons at the end of a dialog or form: the main one first on phones, last on wider screens. */
export function FormActions({ children }: { children: ReactNode }) {
  return <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">{children}</div>;
}

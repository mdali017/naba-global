"use client";

import { useTranslations } from "next-intl";
import { useEffect, useId, useLayoutEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import type { Success } from "@/lib/success";

/** Long enough to read, short enough for someone who enters one thing after another. */
const visibleFor = 2500;

/** Says that a change went through. Closes by itself, or with Enter, Esc or the button. */
export function SuccessDialog({ success, onClose }: { success: Success; onClose: () => void }) {
  const t = useTranslations("Success");
  const commonT = useTranslations("Common");
  const id = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => {
      dialog?.close();
      // The button that was pressed is often gone by now, along with its form.
      if (document.activeElement === document.body) {
        document.getElementById("content")?.focus({ preventScroll: true });
      }
    };
  }, []);

  useEffect(() => {
    const timer = setTimeout(onClose, visibleFor);
    return () => clearTimeout(timer);
  }, [onClose]);

  return (
    <dialog
      ref={dialogRef}
      role="alertdialog"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-text`}
      // React runs effects twice in development, so the event can arrive after reopening.
      onClose={() => !dialogRef.current?.open && onClose()}
      className="modal success-pop m-auto w-[calc(100vw-2rem)] max-w-sm rounded-2xl border border-border bg-surface p-6 text-center text-text sm:p-8"
    >
      <svg aria-hidden viewBox="0 0 80 80" className="mx-auto size-20 text-success">
        <circle cx="40" cy="40" r="37" strokeWidth="3" className="fill-success-soft stroke-current" />
        <path
          d="M25 41.5 35.5 52 56 30"
          pathLength="1"
          strokeWidth="5"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="success-tick fill-none stroke-current"
        />
      </svg>
      <h2 id={`${id}-title`} className="mt-5 text-2xl font-semibold">
        {t("title")}
      </h2>
      <p id={`${id}-text`} className="mt-2 text-muted wrap-anywhere">
        {t(success.text, { number: success.number ?? "" })}
      </p>
      <Button className="mt-6 min-w-32" onClick={onClose}>
        {commonT("done")}
      </Button>
    </dialog>
  );
}

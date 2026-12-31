"use client";

import { X } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  createContext,
  type KeyboardEvent,
  type ReactNode,
  useContext,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";
import { useBackHref } from "@/lib/back-context";

type FormDialogState = { titleId: string; close: () => void };
export const FormDialogContext = createContext<FormDialogState | undefined>(undefined);

/** The dialog a form is in, or nothing when it is on a page of its own. */
export const useFormDialog = () => useContext(FormDialogContext);

/**
 * Shows a "new" page on top of the page it was opened from. The dialog is part of the address, so
 * closing it means going back. See `app/(dashboard)/@modal`.
 */
export function FormDialog({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  // Next.js holds on to the last form when someone goes on to a page that has none.
  if (!pathname.endsWith("/new")) return null;
  return <OpenFormDialog key={pathname}>{children}</OpenFormDialog>;
}

function OpenFormDialog({ children }: { children: ReactNode }) {
  const router = useRouter();
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const changed = useRef(false);
  const closing = useRef(false);
  const mounted = useRef(false);

  const state = useMemo(
    () => ({
      titleId,
      close() {
        // Going back twice would also leave the page behind the dialog.
        if (closing.current) return;
        closing.current = true;
        router.back();
      },
    }),
    [router, titleId],
  );

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    mounted.current = true;
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      mounted.current = false;
      if (dialog?.open) dialog.close();
    };
  }, []);

  /** Esc closes an untouched form only, so nothing typed is lost by accident. */
  function onKeyDown(event: KeyboardEvent<HTMLDialogElement>) {
    const isOwn = (event.target as Element).closest("dialog") === dialogRef.current;
    if (event.key !== "Escape" || !isOwn) return;
    event.preventDefault();
    if (!changed.current) state.close();
  }

  return (
    <FormDialogContext value={state}>
      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        onChange={() => {
          changed.current = true;
        }}
        onKeyDown={onKeyDown}
        // Closed by the browser itself, such as with the back gesture of a phone.
        onClose={() => mounted.current && dialogRef.current?.open === false && state.close()}
        className="modal m-0 h-dvh max-h-none w-screen max-w-none overflow-y-auto bg-background px-4 pb-4 text-text sm:m-auto sm:h-auto sm:max-h-[calc(100dvh-3rem)] sm:min-h-64 sm:w-[calc(100vw-3rem)] sm:max-w-6xl sm:rounded-xl sm:border sm:border-border sm:px-6 sm:pb-6"
      >
        {children}
      </dialog>
    </FormDialogContext>
  );
}

/** Title and close button. Stays in sight while a long form scrolls. */
export function FormDialogHeader({ title, dialog }: { title: string; dialog: FormDialogState }) {
  const t = useTranslations("Common");
  return (
    <div className="sticky top-0 z-10 -mx-4 mb-4 flex items-center justify-between gap-2 border-b border-border bg-surface py-2 pr-2 pl-4 sm:-mx-6 sm:mb-6 sm:pr-3 sm:pl-6">
      <h2 id={dialog.titleId} className="min-w-0 text-lg font-semibold wrap-anywhere">
        {title}
      </h2>
      <button
        type="button"
        aria-label={t("close")}
        onClick={dialog.close}
        className="grid size-11 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-hover hover:text-text"
      >
        <X aria-hidden className="size-5" />
      </button>
    </div>
  );
}

/** Leaves a form after saving, for where it was opened: a list then still has its filters. */
export function useLeave(listHref: string) {
  const router = useRouter();
  const dialog = useFormDialog();
  const back = useBackHref();
  return () => (dialog ? dialog.close() : router.replace(back ?? listHref));
}

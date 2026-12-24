"use client";

import { Menu, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef } from "react";
import { Brand } from "./brand";
import { SidebarNav } from "./sidebar-nav";

/** Menu for phones and tablets. A native modal dialog handles focus and the Esc key. */
export function MobileDrawer() {
  const t = useTranslations("App");
  const dialogRef = useRef<HTMLDialogElement>(null);
  const close = () => dialogRef.current?.close();

  // An open modal hidden by CSS would leave the desktop page unclickable.
  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 64rem)");
    const closeOnDesktop = () => desktop.matches && dialogRef.current?.close();
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);

  return (
    <>
      <button
        type="button"
        aria-label={t("openMenu")}
        aria-haspopup="dialog"
        onClick={() => dialogRef.current?.showModal()}
        className="-ml-2 grid size-11 place-items-center rounded-lg hover:bg-surface-hover lg:hidden"
      >
        <Menu aria-hidden className="size-6" />
      </button>

      <dialog
        ref={dialogRef}
        aria-label={t("mainMenu")}
        onClick={(event) => event.target === event.currentTarget && close()}
        className="drawer m-0 h-dvh max-h-none w-72 max-w-[85vw] bg-sidebar text-sidebar-text lg:hidden"
      >
        <div className="flex h-full flex-col">
          <div className="flex h-16 shrink-0 items-center justify-between border-b border-sidebar-border pr-2 pl-4">
            <Brand />
            <button
              type="button"
              aria-label={t("closeMenu")}
              onClick={close}
              className="grid size-11 place-items-center rounded-lg hover:bg-sidebar-hover focus-visible:outline-sidebar-text"
            >
              <X aria-hidden className="size-5" />
            </button>
          </div>
          <SidebarNav onNavigate={close} />
        </div>
      </dialog>
    </>
  );
}

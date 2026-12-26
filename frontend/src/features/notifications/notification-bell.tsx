"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Bell } from "lucide-react";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import { noticesKey, useNotices } from "./api";
import { NoticeList } from "./notice-list";
import { allSeen, stillSeen, unseenOf, useSeen } from "./seen";

/**
 * The bell at the top of every page. Its number is how many things are new since the list was
 * last opened. The list itself keeps everything that still needs attention.
 */
export function NotificationBell() {
  const t = useTranslations("Notices");
  const format = useFormatters();
  const client = useQueryClient();
  const pathname = usePathname();
  const listRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const { user, company } = useSession();
  const { data: notices } = useNotices();
  const [seen, remember] = useSeen(`${company.id}:${user.id}`);
  const unseen = unseenOf(notices ?? [], seen).length;
  const count = format.number(unseen);

  // The bell stays while pages come and go, so it looks again by itself when it is out of date.
  useEffect(() => {
    void client.refetchQueries({ queryKey: noticesKey, stale: true });
  }, [client, pathname]);

  // After every render, but it only writes when something changed.
  useEffect(() => {
    if (notices) remember(open ? allSeen(notices) : stillSeen(notices, seen));
  });

  return (
    <>
      <button
        type="button"
        popoverTarget="notices"
        aria-label={unseen > 0 ? t("bell", { count }) : t("title")}
        className="relative grid size-11 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-hover hover:text-text"
      >
        <Bell aria-hidden className="size-5" />
        {unseen > 0 && (
          <span
            aria-hidden
            className="absolute top-1 right-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1 text-xs font-semibold text-on-primary"
          >
            {count}
          </span>
        )}
      </button>

      <div
        ref={listRef}
        id="notices"
        popover="auto"
        onBeforeToggle={(event) => setOpen(event.newState === "open")}
        className="fixed inset-auto top-17 right-4 max-h-[calc(100dvh-6rem)] w-96 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-xl border border-border bg-surface p-4 text-text shadow-lg sm:right-6"
      >
        <p className="mb-2 font-semibold">{t("title")}</p>
        {/* Not in the page while it is closed: a search in the page would find it. */}
        {open && <NoticeList onOpen={() => listRef.current?.hidePopover()} />}
      </div>
    </>
  );
}

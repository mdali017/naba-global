"use client";

import clsx from "clsx";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";
import { NotificationBell } from "@/features/notifications/notification-bell";
import { BackProvider } from "@/lib/back-context";
import { savePreference, type Theme } from "@/lib/preferences";
import { useSession } from "@/lib/session-context";
import { useTheme } from "@/lib/use-theme";
import { Brand } from "./brand";
import { LanguageToggle } from "./language-toggle";
import { MobileDrawer } from "./mobile-drawer";
import { SessionNotice } from "./session-notice";
import { SidebarNav } from "./sidebar-nav";
import { ThemeToggle } from "./theme-toggle";
import { UserMenu } from "./user-menu";

type AppShellProps = { initialCollapsed: boolean; initialTheme: Theme; children: ReactNode };

export function AppShell({ initialCollapsed, initialTheme, children }: AppShellProps) {
  const t = useTranslations("App");
  const { company, platform } = useSession();
  const [theme, toggleTheme] = useTheme(initialTheme);
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const CollapseIcon = collapsed ? PanelLeftOpen : PanelLeftClose;
  const collapseLabel = t(collapsed ? "expandSidebar" : "collapseSidebar");

  function changeCollapsed(value: boolean) {
    setCollapsed(value);
    savePreference("sidebar", value ? "collapsed" : "expanded");
  }

  return (
    <div className="flex min-h-dvh">
      <a
        href="#content"
        className="sr-only z-50 rounded-lg bg-primary px-4 py-3 text-on-primary focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        {t("skipToContent")}
      </a>

      <aside
        className={clsx(
          "sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-text transition-[width] lg:flex",
          collapsed ? "w-18" : "w-64",
        )}
      >
        <div className="flex h-16 shrink-0 items-center overflow-hidden border-b border-sidebar-border px-4">
          <Link href="/" className="rounded-lg focus-visible:outline-sidebar-text">
            <Brand compact={collapsed} />
          </Link>
        </div>
        <SidebarNav collapsed={collapsed} onExpand={() => changeCollapsed(false)} />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-2 border-b border-border bg-surface px-4 sm:px-6">
          <MobileDrawer />
          <button
            type="button"
            aria-label={collapseLabel}
            title={collapseLabel}
            onClick={() => changeCollapsed(!collapsed)}
            className="-ml-2 hidden size-11 place-items-center rounded-lg text-muted hover:bg-surface-hover hover:text-text lg:grid"
          >
            <CollapseIcon aria-hidden className="size-5" />
          </button>
          <div className="flex min-w-0 flex-1 items-center gap-3">
            {company.logoId && (
              // A private picture of any size: next/image would need to fetch it without the session.
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={`/api/v1/settings/logo?v=${company.logoId}`}
                alt=""
                className="h-8 max-w-24 shrink-0 object-contain"
              />
            )}
            <p className="truncate font-medium">{company.name}</p>
          </div>
          <div className="hidden items-center gap-2 sm:flex">
            <LanguageToggle />
            <ThemeToggle theme={theme} onToggle={toggleTheme} />
          </div>
          {!platform && <NotificationBell />}
          <UserMenu theme={theme} onToggleTheme={toggleTheme} />
        </header>

        <SessionNotice />
        <main
          id="content"
          tabIndex={-1}
          className="mx-auto w-full max-w-360 flex-1 p-4 outline-none sm:p-6"
        >
          <BackProvider>{children}</BackProvider>
        </main>
      </div>
    </div>
  );
}

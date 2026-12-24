"use client";

import clsx from "clsx";
import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useSession } from "@/lib/session-context";
import { dashboardLink, isActivePath, type NavLabel, visibleNavGroups } from "./nav-items";

const rowClass =
  "relative flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-left text-sm transition-colors hover:bg-sidebar-hover hover:text-sidebar-text focus-visible:outline-sidebar-text lg:min-h-10";

function ActiveMarker() {
  return (
    <span aria-hidden className="absolute inset-y-2 left-0 w-1 rounded-full bg-accent" />
  );
}

type SidebarNavProps = {
  collapsed?: boolean;
  onExpand?: () => void;
  onNavigate?: () => void;
};

export function SidebarNav({ collapsed = false, onExpand, onNavigate }: SidebarNavProps) {
  const t = useTranslations("Nav");
  const appT = useTranslations("App");
  const pathname = usePathname();
  const { permissions } = useSession();
  // The group holding the current page is open unless the user closed it.
  const [toggled, setToggled] = useState<Partial<Record<NavLabel, boolean>>>({});

  const DashboardIcon = dashboardLink.icon;
  const onDashboard = isActivePath(pathname, dashboardLink.href);

  return (
    <nav aria-label={appT("mainMenu")} className="flex-1 overflow-y-auto overscroll-contain p-3">
      <ul className="space-y-1">
        <li>
          <Link
            href={dashboardLink.href}
            onClick={onNavigate}
            aria-current={onDashboard ? "page" : undefined}
            title={collapsed ? t(dashboardLink.label) : undefined}
            className={clsx(
              rowClass,
              onDashboard ? "bg-sidebar-hover text-sidebar-text" : "text-sidebar-muted",
              collapsed && "justify-center",
            )}
          >
            {onDashboard && <ActiveMarker />}
            <DashboardIcon aria-hidden className="size-5 shrink-0" />
            <span className={collapsed ? "sr-only" : undefined}>{t(dashboardLink.label)}</span>
          </Link>
        </li>

        {visibleNavGroups(permissions).map((group) => {
          const active = group.links.some((link) => isActivePath(pathname, link.href));
          const open = !collapsed && (toggled[group.label] ?? active);
          const Icon = group.icon;

          return (
            <li key={group.label}>
              <button
                type="button"
                aria-expanded={open}
                title={collapsed ? t(group.label) : undefined}
                onClick={() => {
                  setToggled((current) => ({ ...current, [group.label]: !open }));
                  if (collapsed) onExpand?.();
                }}
                className={clsx(
                  rowClass,
                  active ? "text-sidebar-text" : "text-sidebar-muted",
                  collapsed && "justify-center",
                )}
              >
                {active && !open && <ActiveMarker />}
                <Icon aria-hidden className="size-5 shrink-0" />
                <span className={collapsed ? "sr-only" : "flex-1"}>{t(group.label)}</span>
                {!collapsed && (
                  <ChevronDown
                    aria-hidden
                    className={clsx("size-4 transition-transform", open && "rotate-180")}
                  />
                )}
              </button>

              {open && (
                <ul className="mt-1 mb-2 space-y-0.5">
                  {group.links.map((link) => {
                    const current = isActivePath(pathname, link.href);
                    return (
                      <li key={link.href}>
                        <Link
                          href={link.href}
                          onClick={onNavigate}
                          aria-current={current ? "page" : undefined}
                          className={clsx(
                            rowClass,
                            "pl-11",
                            current
                              ? "bg-sidebar-hover font-medium text-sidebar-text"
                              : "text-sidebar-muted",
                          )}
                        >
                          {current && <ActiveMarker />}
                          {t(link.label)}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

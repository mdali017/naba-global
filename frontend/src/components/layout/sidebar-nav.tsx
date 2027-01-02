"use client";

import clsx from "clsx";
import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Fragment, Suspense, useState } from "react";
import { useSession } from "@/lib/session-context";
import {
  inventoryLink,
  isActivePath,
  type NavLabel,
  platformLinks,
  visibleNavGroups,
  visibleTopLinks,
} from "./nav-items";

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

export function SidebarNav(props: SidebarNavProps) {
  return (
    <Suspense fallback={<nav className="flex-1 p-3" />}>
      <SidebarNavContent {...props} />
    </Suspense>
  );
}

function SidebarNavContent({ collapsed = false, onExpand, onNavigate }: SidebarNavProps) {
  const t = useTranslations("Nav");
  const appT = useTranslations("App");
  const pathname = usePathname();
  const typeParam = useSearchParams().get("type");
  const { permissions, platform } = useSession();
  /** What someone opened or closed by hand. Counts until they go to another page. */
  const currentKey = typeParam ? `${pathname}?type=${typeParam}` : pathname;
  const [chosen, setChosen] = useState<{ on: string; group?: NavLabel }>();

  const topLinks = platform ? platformLinks : visibleTopLinks(permissions);
  const showInventoryAfterSales =
    !platform && (!inventoryLink.permission || permissions.includes(inventoryLink.permission));
  const groups = visibleNavGroups(permissions).map((group) => ({
    ...group,
    active: group.links.some((link) => isActivePath(pathname, link.href, typeParam)),
  }));
  const inventoryAnchor: NavLabel = groups.some((group) => group.label === "finance")
    ? "finance"
    : "sales";
  // One group at a time, so the menu stays short: the one with the current page, or the chosen one.
  const openGroup =
    chosen?.on === currentKey ? chosen.group : groups.find(({ active }) => active)?.label;

  return (
    <nav aria-label={appT("mainMenu")} className="flex-1 overflow-y-auto overscroll-contain p-3">
      <ul className="space-y-1">
        {topLinks.map(({ label, href, icon: Icon }) => {
          const current = isActivePath(pathname, href, typeParam);
          return (
            <li key={href}>
              <Link
                href={href}
                onClick={onNavigate}
                aria-current={current ? "page" : undefined}
                title={collapsed ? t(label) : undefined}
                className={clsx(
                  rowClass,
                  current ? "bg-sidebar-hover text-sidebar-text" : "text-sidebar-muted",
                  collapsed && "justify-center",
                )}
              >
                {current && <ActiveMarker />}
                <Icon aria-hidden className="size-5 shrink-0" />
                <span className={collapsed ? "sr-only" : undefined}>{t(label)}</span>
              </Link>
            </li>
          );
        })}

        {groups.map(({ active, ...group }) => {
          const open = !collapsed && openGroup === group.label;
          const Icon = group.icon;
          const inventoryActive =
            showInventoryAfterSales &&
            group.label === inventoryAnchor &&
            isActivePath(pathname, inventoryLink.href, typeParam);
          const InventoryIcon = inventoryLink.icon;

          return (
            <Fragment key={group.label}>
              <li>
                <button
                  type="button"
                  aria-expanded={open}
                  title={collapsed ? t(group.label) : undefined}
                  onClick={() => {
                    setChosen({ on: currentKey, group: open ? undefined : group.label });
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
                      const current = isActivePath(pathname, link.href, typeParam);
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
                            {t(link.title ?? link.label)}
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </li>
              {showInventoryAfterSales && group.label === inventoryAnchor && (
                <li>
                  <Link
                    href={inventoryLink.href}
                    onClick={onNavigate}
                    aria-current={inventoryActive ? "page" : undefined}
                    title={collapsed ? t(inventoryLink.label) : undefined}
                    className={clsx(
                      rowClass,
                      inventoryActive
                        ? "bg-sidebar-hover text-sidebar-text"
                        : "text-sidebar-muted",
                      collapsed && "justify-center",
                    )}
                  >
                    {inventoryActive && <ActiveMarker />}
                    <InventoryIcon aria-hidden className="size-5 shrink-0" />
                    <span className={collapsed ? "sr-only" : undefined}>
                      {t(inventoryLink.label)}
                    </span>
                  </Link>
                </li>
              )}
            </Fragment>
          );
        })}
      </ul>
    </nav>
  );
}

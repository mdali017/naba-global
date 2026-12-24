"use client";

import clsx from "clsx";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

type SectionTabsProps = { label: string; tabs: { label: string; href: string }[] };

/** Pages that belong together. Scrolls sideways by itself when a phone is too narrow. */
export function SectionTabs({ label, tabs }: SectionTabsProps) {
  const pathname = usePathname();
  const currentRef = useRef<HTMLAnchorElement>(null);

  // On a phone the current tab may be beyond the edge of the row.
  useEffect(() => {
    currentRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [pathname]);

  return (
    <nav aria-label={label} className="mb-4 flex gap-1 overflow-x-auto border-b border-border">
      {tabs.map((tab) => {
        const current = pathname === tab.href;
        return (
          <Link
            key={tab.href}
            ref={current ? currentRef : undefined}
            href={tab.href}
            aria-current={current ? "page" : undefined}
            className={clsx(
              "flex min-h-11 shrink-0 items-center border-b-2 px-4 text-sm font-medium",
              current
                ? "border-primary text-primary"
                : "border-transparent text-muted hover:text-text",
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}

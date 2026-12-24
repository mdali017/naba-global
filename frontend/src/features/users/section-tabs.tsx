"use client";

import clsx from "clsx";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";

const tabs = [
  { label: "usersTab", href: "/users" },
  { label: "rolesTab", href: "/users/roles" },
] as const;

export function SectionTabs() {
  const t = useTranslations("Users");
  const navT = useTranslations("Nav");
  const pathname = usePathname();

  return (
    <nav aria-label={navT("users")} className="mb-4 flex gap-1 border-b border-border">
      {tabs.map((tab) => {
        const current = pathname === tab.href;
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={current ? "page" : undefined}
            className={clsx(
              "-mb-px flex min-h-11 items-center border-b-2 px-4 text-sm font-medium",
              current
                ? "border-primary text-primary"
                : "border-transparent text-muted hover:text-text",
            )}
          >
            {t(tab.label)}
          </Link>
        );
      })}
    </nav>
  );
}

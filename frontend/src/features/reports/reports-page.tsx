"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { Card } from "@/components/ui/card";
import { useReports } from "./api";

/** Every report this user may open. */
export function ReportsPage() {
  const t = useTranslations("Reports");
  const navT = useTranslations("Nav");
  const reports = useReports();

  return (
    <>
      <PageHeader title={navT("reports")} />
      <QueryState query={reports}>
        {(groups) =>
          groups.length > 0 ? (
            <div className="grid items-start gap-4 md:grid-cols-2 2xl:grid-cols-3">
              {groups.map((group) => (
                <Card key={group.key} title={group.title}>
                  <ul className="divide-y divide-border">
                    {group.reports.map(({ key, title }) => (
                      <li key={key}>
                        <Link
                          href={`/reports/${key}`}
                          className="-mx-2 flex min-h-11 items-center gap-3 rounded-lg px-2 py-2 text-sm font-medium hover:bg-surface-hover"
                        >
                          <span className="min-w-0 flex-1">{title}</span>
                          <ChevronRight aria-hidden className="size-4 shrink-0 text-muted" />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </Card>
              ))}
            </div>
          ) : (
            <p className="text-muted">{t("none")}</p>
          )
        }
      </QueryState>
    </>
  );
}

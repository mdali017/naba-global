import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { QueryState } from "@/components/shared/query-state";
import { useFormatters } from "@/lib/use-formatters";
import { noticeLinks, useNotices } from "./api";

/** What needs attention, each with its number and the list it is about. */
export function NoticeList({ onOpen }: { onOpen?: () => void }) {
  const t = useTranslations("Notices");
  const format = useFormatters();
  const notices = useNotices();

  return (
    <QueryState query={notices}>
      {(rows) =>
        rows.length === 0 ? (
          <p className="text-sm text-muted">{t("none")}</p>
        ) : (
          <ul className="divide-y divide-border">
            {rows.map(({ key, count }) => (
              <li key={key}>
                <Link
                  href={noticeLinks[key]}
                  onClick={onOpen}
                  className="-mx-2 flex min-h-13 items-center gap-3 rounded-lg px-2 hover:bg-surface-hover"
                >
                  <span className="min-w-8 text-xl font-semibold">{format.number(count)}</span>
                  <span className="min-w-0 flex-1 text-sm">{t(`about.${key}`)}</span>
                  <ChevronRight aria-hidden className="size-4 shrink-0 text-muted" />
                </Link>
              </li>
            ))}
          </ul>
        )
      }
    </QueryState>
  );
}

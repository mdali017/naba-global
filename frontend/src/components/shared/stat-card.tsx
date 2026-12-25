import clsx from "clsx";
import { ChevronRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

type StatCardProps = {
  label: string;
  value: string;
  note?: ReactNode;
  /** Where the figure comes from. The whole card becomes the link. */
  href?: string;
};

const box = "min-w-0 rounded-xl border border-border bg-surface p-4 sm:p-5";

export function StatCard({ label, value, note, href }: StatCardProps) {
  const content = (
    <>
      <span className="flex items-start justify-between gap-2 text-sm text-muted">
        {label}
        {href && <ChevronRight aria-hidden className="mt-0.5 size-4 shrink-0" />}
      </span>
      <span
        className={clsx(
          "mt-1 block font-semibold wrap-anywhere",
          // An amount of many crores would not fit on one line otherwise.
          value.length > 14 ? "text-sm sm:text-lg" : "text-lg sm:text-2xl",
        )}
      >
        {value}
      </span>
      {note && <span className="mt-1 block text-xs text-muted sm:text-sm">{note}</span>}
    </>
  );
  if (!href) return <div className={box}>{content}</div>;
  return (
    <Link href={href} className={clsx(box, "block transition-colors hover:bg-surface-hover")}>
      {content}
    </Link>
  );
}

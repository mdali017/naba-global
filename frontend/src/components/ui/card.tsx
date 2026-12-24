import clsx from "clsx";
import type { ReactNode } from "react";

type CardProps = { title: string; action?: ReactNode; className?: string; children: ReactNode };

export function Card({ title, action, className, children }: CardProps) {
  return (
    <section
      className={clsx("min-w-0 rounded-xl border border-border bg-surface p-4 sm:p-5", className)}
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h2 className="font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

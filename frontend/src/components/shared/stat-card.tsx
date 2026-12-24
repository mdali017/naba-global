import type { ReactNode } from "react";

type StatCardProps = { label: string; value: string; note?: ReactNode };

export function StatCard({ label, value, note }: StatCardProps) {
  return (
    <div className="min-w-0 rounded-xl border border-border bg-surface p-4 sm:p-5">
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-1 text-lg font-semibold wrap-anywhere sm:text-2xl">{value}</p>
      {note && <p className="mt-1 text-xs text-muted sm:text-sm">{note}</p>}
    </div>
  );
}

import type { ReactNode } from "react";

type PageHeaderProps = { title: string; meta?: ReactNode; actions?: ReactNode };

export function PageHeader({ title, meta, actions }: PageHeaderProps) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:items-start xl:flex-row xl:items-center xl:justify-between">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">{title}</h1>
        {meta}
      </div>
      {actions}
    </div>
  );
}

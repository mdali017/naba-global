import type { ReactNode } from "react";

type MessagePageProps = { title: string; text: string; action?: ReactNode };

/** Full-area message: not found, error, or nothing here yet. */
export function MessagePage({ title, text, action }: MessagePageProps) {
  return (
    <div className="flex flex-col items-center rounded-xl border border-border bg-surface px-4 py-16 text-center">
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="mt-2 max-w-md text-muted">{text}</p>
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}

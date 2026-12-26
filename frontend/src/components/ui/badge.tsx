import clsx from "clsx";
import type { ReactNode } from "react";

const tones = {
  neutral: "bg-neutral-soft text-text",
  info: "bg-info-soft text-info",
  success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning",
  danger: "bg-danger-soft text-danger",
};

export type Tone = keyof typeof tones;

export function Badge({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span
      className={clsx(
        "inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium sm:whitespace-nowrap",
        tones[tone],
      )}
    >
      {children}
    </span>
  );
}

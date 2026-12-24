import type { ComponentProps } from "react";

/** The whole label is the touch target. */
export function Checkbox({ label, ...props }: ComponentProps<"input"> & { label: string }) {
  return (
    <label className="flex min-h-11 items-center gap-2.5 text-sm has-disabled:text-muted lg:min-h-9">
      <input type="checkbox" className="size-5 shrink-0 accent-primary lg:size-4" {...props} />
      {label}
    </label>
  );
}

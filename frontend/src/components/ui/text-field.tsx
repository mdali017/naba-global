import clsx from "clsx";
import { type ComponentProps, type ReactNode, useId } from "react";

type TextFieldProps = ComponentProps<"input"> & { label: string; action?: ReactNode };

/** Text is 16px on phones: with less, iOS zooms the page when the field gets focus. */
export function TextField({ label, action, className, ...props }: TextFieldProps) {
  const id = useId();

  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          className={clsx(
            "min-h-11 w-full rounded-lg border border-field-border bg-surface px-3 text-base sm:text-sm",
            action && "pr-12",
          )}
          {...props}
        />
        {action && <div className="absolute inset-y-0 right-0">{action}</div>}
      </div>
    </div>
  );
}

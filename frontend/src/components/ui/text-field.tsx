import clsx from "clsx";
import { type ComponentProps, type ReactNode, useId } from "react";

type TextFieldProps = ComponentProps<"input"> & {
  label: string;
  hint?: string;
  action?: ReactNode;
};

/** Text is 16px on phones: with less, iOS zooms the page when the field gets focus. */
export function TextField({ label, hint, action, className, ...props }: TextFieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;

  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          aria-describedby={hint && hintId}
          className={clsx(
            "min-h-11 w-full rounded-lg border border-field-border bg-surface px-3 text-base read-only:bg-surface-hover disabled:opacity-60 sm:text-sm",
            action && "pr-12",
          )}
          {...props}
        />
        {action && <div className="absolute inset-y-0 right-0">{action}</div>}
      </div>
      {hint && (
        <p id={hintId} className="mt-1.5 text-sm text-muted">
          {hint}
        </p>
      )}
    </div>
  );
}

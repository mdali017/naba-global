import { type ComponentProps, useId } from "react";

type TextAreaFieldProps = ComponentProps<"textarea"> & { label: string; hint?: string };

export function TextAreaField({ label, hint, className, ...props }: TextAreaFieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;

  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium">
        {label}
      </label>
      <textarea
        id={id}
        rows={3}
        aria-describedby={hint && hintId}
        className="block w-full rounded-lg border border-field-border bg-surface px-3 py-2 text-base disabled:opacity-60 sm:text-sm"
        {...props}
      />
      {hint && (
        <p id={hintId} className="mt-1.5 text-sm text-muted">
          {hint}
        </p>
      )}
    </div>
  );
}

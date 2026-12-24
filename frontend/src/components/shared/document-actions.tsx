"use client";

import { useTranslations } from "next-intl";
import { type ComponentProps, type ReactNode, type SubmitEvent, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FormActions, Modal } from "@/components/ui/modal";
import { TextField } from "@/components/ui/text-field";
import type { ActionInput } from "@/lib/document-api";
import { textOf } from "@/lib/form";
import { useApiErrorText } from "@/lib/use-api-error-text";

export type DocumentAction = {
  /** Last part of the address in the API, such as "post". */
  path: string;
  label: string;
  /** What will happen, shown before it is confirmed. */
  text: string;
  variant?: ComponentProps<typeof Button>["variant"];
  needsReason?: boolean;
  /** Anything else that has to be filled in, and how to send it. */
  fields?: ReactNode;
  toBody?: (form: FormData) => object;
};

type DocumentActionsProps = {
  actions: (DocumentAction | false)[];
  act: {
    mutate: (input: ActionInput, options: { onSuccess: () => void }) => void;
    reset: () => void;
    isPending: boolean;
    error: Error | null;
  };
};

/** Buttons for the next steps of a document. Each one says what it does and asks once more. */
export function DocumentActions({ actions, act }: DocumentActionsProps) {
  const [open, setOpen] = useState<DocumentAction>();
  const t = useTranslations("Common");
  const documentT = useTranslations("Documents");
  const errorText = useApiErrorText();

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!open) return;
    const form = new FormData(event.currentTarget);
    act.mutate(
      {
        path: open.path,
        body: { ...(open.needsReason && { reason: textOf(form, "reason") }), ...open.toBody?.(form) },
      },
      { onSuccess: () => setOpen(undefined) },
    );
  }

  return (
    <>
      {actions.map(
        (action) =>
          action && (
            <Button
              key={action.path}
              variant={action.variant ?? "primary"}
              onClick={() => {
                act.reset();
                setOpen(action);
              }}
            >
              {action.label}
            </Button>
          ),
      )}
      {open && (
        <Modal title={open.label} onClose={() => setOpen(undefined)}>
          <form onSubmit={submit} className="space-y-4">
            <p className="text-sm">{open.text}</p>
            {open.fields}
            {open.needsReason && (
              <TextField
                label={documentT("reason")}
                name="reason"
                minLength={3}
                maxLength={300}
                autoComplete="off"
                required
              />
            )}
            {act.error && <Alert>{errorText(act.error)}</Alert>}
            <FormActions>
              <Button variant="secondary" onClick={() => setOpen(undefined)}>
                {t("back")}
              </Button>
              <Button
                type="submit"
                variant={open.variant === "danger" ? "danger" : "primary"}
                disabled={act.isPending}
              >
                {open.label}
              </Button>
            </FormActions>
          </form>
        </Modal>
      )}
    </>
  );
}

/** Buttons at the top of a document: the main one first on phones, last on wider screens. */
export function ActionBar({ children }: { children: ReactNode }) {
  return (
    <div className="flex w-full flex-col-reverse gap-2 sm:w-auto sm:flex-row sm:flex-wrap xl:justify-end">
      {children}
    </div>
  );
}

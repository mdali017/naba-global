"use client";

import { useTranslations } from "next-intl";
import { useRef } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api-client";
import { useApiErrorText } from "@/lib/use-api-error-text";

type ImageFieldProps = {
  src: string | null;
  alt: string;
  emptyText: string;
  editable: boolean;
  pending: boolean;
  error: Error | null;
  /** Called with a new picture, or with null to remove the current one. */
  onChange: (file: File | null) => void;
};

/** Shows a picture and saves a new one as soon as it is chosen. */
export function ImageField(props: ImageFieldProps) {
  const { src, alt, emptyText, editable, pending, error, onChange } = props;
  const t = useTranslations("ImageField");
  const errorText = useApiErrorText();
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <div className="grid h-28 w-44 shrink-0 place-items-center rounded-lg border border-border p-2 text-center text-sm text-muted">
          {src ? (
            // eslint-disable-next-line @next/next/no-img-element -- private, needs the session
            <img src={src} alt={alt} className="max-h-24 max-w-full object-contain" />
          ) : (
            emptyText
          )}
        </div>
        {editable && (
          <div>
            <input
              ref={inputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              aria-label={t("choose")}
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) onChange(file);
                // So the same file can be chosen again after an error.
                event.target.value = "";
              }}
            />
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                disabled={pending}
                onClick={() => inputRef.current?.click()}
              >
                {t(pending ? "saving" : src ? "replace" : "choose")}
              </Button>
              {src && (
                <Button variant="danger" disabled={pending} onClick={() => onChange(null)}>
                  {t("remove")}
                </Button>
              )}
            </div>
            <p className="mt-2 text-sm text-muted">{t("rule")}</p>
          </div>
        )}
      </div>
      {error && (
        <Alert>
          {error instanceof ApiError && error.status === 413 ? t("tooLarge") : errorText(error)}
        </Alert>
      )}
    </div>
  );
}

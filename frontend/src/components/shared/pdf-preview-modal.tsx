"use client";

import clsx from "clsx";
import { Download } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { fetchPdfBlob } from "@/lib/api-client";
import { useApiErrorText } from "@/lib/use-api-error-text";

type PdfPreviewModalProps = {
  title: string;
  /** API path without `?language=...`, e.g. `/orders/<id>/pdf`. */
  path: string;
  /** File name including `.pdf`. */
  fileName: string;
  onClose: () => void;
};

/** Previews a generated PDF inside a modal so the user can inspect or switch language before downloading. */
export function PdfPreviewModal({ title, path, fileName, onClose }: PdfPreviewModalProps) {
  const t = useTranslations("Print");
  const commonT = useTranslations("Common");
  const errorText = useApiErrorText();
  const appLocale = useLocale();
  const [language, setLanguage] = useState<"en" | "bn">(appLocale === "bn" ? "bn" : "en");
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    let active = true;
    let currentUrl: string | null = null;
    const separator = path.includes("?") ? "&" : "?";

    fetchPdfBlob(`${path}${separator}language=${language}`)
      .then((blob) => {
        if (!active) return;
        currentUrl = URL.createObjectURL(blob);
        setBlobUrl(currentUrl);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err : new Error("PDF preview failed"));
        setLoading(false);
      });

    return () => {
      active = false;
      if (currentUrl) URL.revokeObjectURL(currentUrl);
    };
  }, [path, language]);

  function changeLanguage(next: "en" | "bn") {
    if (next === language) return;
    setLoading(true);
    setError(null);
    setBlobUrl(null);
    setLanguage(next);
  }

  function download() {
    if (!blobUrl) return;
    const link = document.createElement("a");
    link.href = blobUrl;
    link.download = fileName;
    link.click();
  }

  return (
    <Modal size="2xl" title={title} onClose={onClose}>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            role="group"
            aria-label={t("print")}
            className="inline-flex overflow-hidden rounded-lg border border-field-border bg-surface"
          >
            {(["en", "bn"] as const).map((code) => (
              <button
                key={code}
                type="button"
                aria-pressed={language === code}
                onClick={() => changeLanguage(code)}
                className={clsx(
                  "min-h-11 px-3 text-sm font-medium transition-colors lg:min-h-9",
                  language === code
                    ? "bg-primary text-on-primary"
                    : "text-muted hover:bg-surface-hover hover:text-text",
                )}
              >
                {t(code)}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <Button variant="secondary" onClick={onClose}>
              {commonT("close")}
            </Button>
            <Button onClick={download} disabled={!blobUrl || loading}>
              <Download aria-hidden className="size-4 shrink-0" />
              {t("downloadPdf")}
            </Button>
          </div>
        </div>

        {loading && (
          <div
            role="status"
            className="grid h-[68dvh] place-items-center rounded-lg border border-border bg-surface text-sm text-muted"
          >
            {t("making")}
          </div>
        )}
        {error && <Alert>{errorText(error)}</Alert>}
        {!loading && !error && blobUrl && (
          <iframe
            src={`${blobUrl}#navpanes=0&toolbar=0&view=FitH`}
            title={fileName}
            className="h-[68dvh] w-full rounded-lg border border-border bg-surface"
          />
        )}
      </div>
    </Modal>
  );
}

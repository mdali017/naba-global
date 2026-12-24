"use client";

import { useMutation } from "@tanstack/react-query";
import { Printer } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { openPdf } from "@/lib/api-client";
import { useApiErrorText } from "@/lib/use-api-error-text";

type Print = {
  label: string;
  /** Address in the API. The language is added to it. */
  path: string;
  /** Name of the file, without ".pdf". */
  name: string;
  /** An official form that exists in one language only. */
  onlyBangla?: boolean;
};

const languages = ["bn", "en"] as const;

/** Opens a document as a PDF, in the language the reader needs and not that of the screen. */
export function PrintButton({ prints }: { prints: Print[] }) {
  const t = useTranslations("Print");
  const errorText = useApiErrorText();
  const [open, setOpen] = useState(false);
  const print = useMutation({
    mutationFn: ({ path, name }: { path: string; name: string }) => openPdf(path, `${name}.pdf`),
    onSuccess: () => setOpen(false),
  });

  return (
    <>
      <Button
        variant="secondary"
        onClick={() => {
          print.reset();
          setOpen(true);
        }}
      >
        <Printer aria-hidden className="size-4 shrink-0" />
        {t("print")}
      </Button>
      {open && (
        <Modal title={t("print")} onClose={() => setOpen(false)}>
          <div className="space-y-4">
            <p className="text-sm">{t("text")}</p>
            {prints.map(({ label, path, name, onlyBangla }) => (
              <div key={path} role="group" aria-label={label} className="space-y-2">
                <p className="text-sm font-medium">{label}</p>
                <div className="grid grid-cols-2 gap-2">
                  {languages
                    .filter((language) => language === "bn" || !onlyBangla)
                    .map((language) => (
                      <Button
                        key={language}
                        variant="secondary"
                        disabled={print.isPending}
                        onClick={() =>
                          print.mutate({
                            path: `${path}${path.includes("?") ? "&" : "?"}language=${language}`,
                            name,
                          })
                        }
                      >
                        {t(language)}
                      </Button>
                    ))}
                </div>
              </div>
            ))}
            {print.isPending && <p role="status" className="text-sm text-muted">{t("making")}</p>}
            {print.isError && <Alert>{errorText(print.error)}</Alert>}
          </div>
        </Modal>
      )}
    </>
  );
}

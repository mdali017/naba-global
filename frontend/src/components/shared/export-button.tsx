"use client";

import { useMutation } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { useTranslations } from "next-intl";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { downloadFile } from "@/lib/api-client";
import { useApiErrorText } from "@/lib/use-api-error-text";

/** Downloads a list as an Excel file, with the filters that are in the path. */
export function ExportButton({ path, name }: { path: string; name: string }) {
  const t = useTranslations("Import");
  const errorText = useApiErrorText();
  const download = useMutation({ mutationFn: () => downloadFile(path, `${name}.xlsx`) });
  return (
    <>
      <Button variant="secondary" disabled={download.isPending} onClick={() => download.mutate()}>
        <Download aria-hidden className="size-4 shrink-0" />
        {t("export")}
      </Button>
      {download.isError && <Alert>{errorText(download.error)}</Alert>}
    </>
  );
}

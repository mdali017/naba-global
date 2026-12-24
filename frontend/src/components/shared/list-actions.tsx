"use client";

import { useMutation } from "@tanstack/react-query";
import { Download, Plus, Upload } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button, ButtonLink } from "@/components/ui/button";
import { downloadFile } from "@/lib/api-client";
import { useSession } from "@/lib/session-context";
import { useApiErrorText } from "@/lib/use-api-error-text";
import { ImportDialog } from "./import-dialog";

type ListActionsProps = {
  /** The module's name in addresses and permissions, such as "dealers". */
  module: string;
  title: string;
  addLabel: string;
  exportPath: string;
};

/** Add, import and export, as far as the user may. Goes at the top of a list page. */
export function ListActions({ module, title, addLabel, exportPath }: ListActionsProps) {
  const t = useTranslations("Import");
  const errorText = useApiErrorText();
  const { permissions } = useSession();
  const [importing, setImporting] = useState(false);
  const download = useMutation({ mutationFn: () => downloadFile(exportPath, `${module}.xlsx`) });
  const mayCreate = permissions.includes(`${module}.create`);

  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap xl:justify-end">
        {permissions.includes(`${module}.export`) && (
          <Button
            variant="secondary"
            disabled={download.isPending}
            onClick={() => download.mutate()}
          >
            <Download aria-hidden className="size-4 shrink-0" />
            {t("export")}
          </Button>
        )}
        {mayCreate && (
          <>
            <Button variant="secondary" onClick={() => setImporting(true)}>
              <Upload aria-hidden className="size-4 shrink-0" />
              {t("import")}
            </Button>
            <ButtonLink href={`/${module}/new`} className="col-span-2 max-sm:order-first">
              <Plus aria-hidden className="size-4 shrink-0" />
              {addLabel}
            </ButtonLink>
          </>
        )}
      </div>
      {download.isError && <Alert>{errorText(download.error)}</Alert>}
      {importing && (
        <ImportDialog module={module} title={title} onClose={() => setImporting(false)} />
      )}
    </div>
  );
}

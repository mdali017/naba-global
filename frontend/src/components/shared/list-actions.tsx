"use client";

import { Plus, Upload } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { useSession } from "@/lib/session-context";
import { ExportButton } from "./export-button";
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
  const { permissions } = useSession();
  const [importing, setImporting] = useState(false);
  const mayCreate = permissions.includes(`${module}.create`);

  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap xl:justify-end">
        {permissions.includes(`${module}.export`) && (
          <ExportButton path={exportPath} name={module} />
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
      {importing && (
        <ImportDialog module={module} title={title} onClose={() => setImporting(false)} />
      )}
    </div>
  );
}

"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FormActions, Modal } from "@/components/ui/modal";
import { api, downloadFile } from "@/lib/api-client";
import { useApiErrorText } from "@/lib/use-api-error-text";
import { useFormatters } from "@/lib/use-formatters";

type Problem = "required" | "invalid" | "unknown" | "repeated";
type Preview = {
  columns: { key: string; header: { en: string; bn: string } }[];
  rows: {
    row: number;
    key: string;
    status: "new" | "exists" | "invalid";
    errors: { column: string; problem: Problem }[];
  }[];
  newMasters: { name: string }[];
};
type Result = { added: number; skipped: number; invalid: number };

const maxShown = 50;

type ImportDialogProps = { module: string; title: string; onClose: () => void };

/** Template, then a check that saves nothing, then the import itself. */
export function ImportDialog({ module, title, onClose }: ImportDialogProps) {
  const t = useTranslations("Import");
  const commonT = useTranslations("Common");
  const errorText = useApiErrorText();
  const format = useFormatters();
  const locale = useLocale();
  const client = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File>();

  const template = useMutation({
    mutationFn: () =>
      downloadFile(`/${module}/import/template?language=${locale}`, `${module}-template.xlsx`),
  });
  const preview = useMutation({
    mutationFn: (body: File) => api<Preview>(`/${module}/import/preview`, { method: "POST", body }),
  });
  const run = useMutation({
    mutationFn: (body: File) => api<Result>(`/${module}/import`, { method: "POST", body }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: [module] });
      void client.invalidateQueries({ queryKey: ["masters"] });
    },
  });
  const error = template.error ?? preview.error ?? run.error;

  function choose(chosen: File) {
    setFile(chosen);
    run.reset();
    preview.mutate(chosen);
  }

  if (run.isSuccess) {
    const { added, skipped, invalid } = run.data;
    return (
      <Modal title={title} onClose={onClose}>
        <p role="status" className="mb-6">
          {t("result", {
            added: format.number(added),
            skipped: format.number(skipped),
            invalid: format.number(invalid),
          })}
        </p>
        <FormActions>
          <Button onClick={onClose}>{commonT("done")}</Button>
        </FormActions>
      </Modal>
    );
  }

  const data = preview.data;
  const count = (status: Preview["rows"][number]["status"]) =>
    data?.rows.filter((row) => row.status === status).length ?? 0;
  const invalidRows = data?.rows.filter((row) => row.status === "invalid") ?? [];
  const columnName = (key: string) =>
    data?.columns.find((column) => column.key === key)?.header[locale] ?? key;

  return (
    <Modal title={title} onClose={onClose}>
      <div className="space-y-4 text-sm">
        <ol className="list-decimal space-y-1.5 pl-5">
          <li>{t("step1")}</li>
          <li>{t("step2")}</li>
          <li>{t("step3")}</li>
        </ol>
        <input
          ref={inputRef}
          type="file"
          accept=".xlsx"
          aria-label={t("chooseFile")}
          className="hidden"
          onChange={(event) => {
            const chosen = event.target.files?.[0];
            if (chosen) choose(chosen);
            // So the same file can be chosen again after it was corrected.
            event.target.value = "";
          }}
        />
        <div className="grid gap-2 sm:grid-cols-2">
          <Button
            variant="secondary"
            disabled={template.isPending}
            onClick={() => template.mutate()}
          >
            {t("template")}
          </Button>
          <Button
            variant="secondary"
            disabled={preview.isPending}
            onClick={() => inputRef.current?.click()}
          >
            {t(preview.isPending ? "checking" : "chooseFile")}
          </Button>
        </div>

        {data && (
          <div role="status" className="space-y-3">
            <p className="wrap-anywhere text-muted">{file?.name}</p>
            <div className="flex flex-wrap gap-2">
              <Badge tone="success">{t("new", { count: format.number(count("new")) })}</Badge>
              <Badge>{t("exists", { count: format.number(count("exists")) })}</Badge>
              <Badge tone={invalidRows.length ? "danger" : "neutral"}>
                {t("invalid", { count: format.number(invalidRows.length) })}
              </Badge>
            </div>
            {data.newMasters.length > 0 && (
              <p>{t("newMasters", { names: data.newMasters.map(({ name }) => name).join(", ") })}</p>
            )}
            {invalidRows.length > 0 && (
              <ul className="max-h-48 divide-y divide-border overflow-y-auto rounded-lg border border-border">
                {invalidRows.slice(0, maxShown).map(({ row, errors }) => (
                  <li key={row} className="px-3 py-2">
                    <span className="font-medium">{t("row", { row: format.number(row) })}</span>{" "}
                    {errors
                      .map(({ column, problem }) => `${columnName(column)}: ${t(`problem.${problem}`)}`)
                      .join("; ")}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {error && <Alert>{errorText(error)}</Alert>}
        <FormActions>
          <Button variant="secondary" onClick={onClose}>
            {commonT("cancel")}
          </Button>
          <Button
            disabled={!file || count("new") === 0 || preview.isPending || run.isPending}
            onClick={() => file && run.mutate(file)}
          >
            {run.isPending ? commonT("saving") : t("run", { count: format.number(count("new")) })}
          </Button>
        </FormActions>
      </div>
    </Modal>
  );
}

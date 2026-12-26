"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Paperclip } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ApiError, api } from "@/lib/api-client";
import { useApiErrorText } from "@/lib/use-api-error-text";
import { QueryState } from "./query-state";

type File_ = { fileId: string; name: string };

type AttachmentsCardProps = {
  /** Address of the document in the API, such as "/goods-receipts/<id>". */
  path: string;
  mayAdd: boolean;
  /** Files of a document that is not a draft any more are evidence and stay. */
  mayRemove: boolean;
};

/** Pictures and PDFs that belong to a document, such as the supplier's paper. */
export function AttachmentsCard({ path, mayAdd, mayRemove }: AttachmentsCardProps) {
  const t = useTranslations("Documents");
  const imageT = useTranslations("ImageField");
  const errorText = useApiErrorText();
  const client = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const queryKey = ["files", path];
  const files = useQuery({ queryKey, queryFn: () => api<File_[]>(`${path}/files`) });
  const onSuccess = () => void client.invalidateQueries({ queryKey });
  const add = useMutation({
    mutationFn: (file: File) =>
      api(`${path}/files?name=${encodeURIComponent(file.name)}`, { method: "POST", body: file }),
    meta: { success: "uploaded" },
    onSuccess,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api(`${path}/files/${id}`, { method: "DELETE" }),
    meta: { success: "deleted" },
    onSuccess,
  });
  const error = add.error ?? remove.error;

  return (
    <Card title={t("files")}>
      <QueryState query={files}>
        {(rows) =>
          rows.length === 0 ? (
            <p className="text-sm text-muted">{t("noFiles")}</p>
          ) : (
            <ul className="divide-y divide-border">
              {rows.map(({ fileId, name }) => (
                <li key={fileId} className="flex items-center justify-between gap-3 py-1">
                  <a
                    href={`/api/v1${path}/files/${fileId}`}
                    target="_blank"
                    rel="noreferrer"
                    className="flex min-h-11 min-w-0 items-center gap-2 text-sm font-medium text-primary underline underline-offset-2"
                  >
                    <Paperclip aria-hidden className="size-4 shrink-0" />
                    <span className="min-w-0 wrap-anywhere">{name}</span>
                  </a>
                  {mayRemove && (
                    <Button
                      variant="danger"
                      disabled={remove.isPending}
                      aria-label={t("removeFile", { name })}
                      onClick={() => remove.mutate(fileId)}
                    >
                      {imageT("remove")}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )
        }
      </QueryState>
      {mayAdd && (
        <div className="mt-4">
          <input
            ref={inputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,application/pdf"
            aria-label={t("addFile")}
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) add.mutate(file);
              event.target.value = "";
            }}
          />
          <Button
            variant="secondary"
            disabled={add.isPending}
            onClick={() => inputRef.current?.click()}
          >
            {add.isPending ? imageT("saving") : t("addFile")}
          </Button>
          <p className="mt-2 text-sm text-muted">{t("fileRule")}</p>
        </div>
      )}
      {error && (
        <div className="mt-4">
          <Alert>
            {error instanceof ApiError && error.status === 413 ? t("fileTooLarge") : errorText(error)}
          </Alert>
        </div>
      )}
    </Card>
  );
}

"use client";

import { ArrowLeft } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { ButtonLink } from "@/components/ui/button";
import { useBackHref } from "@/lib/back-context";
import { FormDialogHeader, useFormDialog } from "./form-dialog";

type PageHeaderProps = { title: string; meta?: ReactNode; actions?: ReactNode };

export function PageHeader({ title, meta, actions }: PageHeaderProps) {
  const t = useTranslations("Common");
  const back = useBackHref();
  const dialog = useFormDialog();
  if (dialog) return <FormDialogHeader title={title} dialog={dialog} />;

  return (
    <div className="mb-6 flex flex-col gap-4 sm:items-start xl:flex-row xl:items-center xl:justify-between">
      <div className="flex min-w-0 items-start gap-3">
        {back && (
          <ButtonLink
            variant="secondary"
            href={back}
            aria-label={t("back")}
            title={t("back")}
            className="shrink-0 max-sm:w-11 max-sm:px-0"
          >
            <ArrowLeft aria-hidden className="size-5 shrink-0" />
            <span aria-hidden className="max-sm:hidden">
              {t("back")}
            </span>
          </ButtonLink>
        )}
        <div className="flex min-h-11 min-w-0 flex-wrap items-center gap-x-3 gap-y-1 lg:min-h-10">
          <h1 className="text-2xl font-semibold wrap-anywhere">{title}</h1>
          {meta}
        </div>
      </div>
      {actions}
    </div>
  );
}

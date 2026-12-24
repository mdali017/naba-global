"use client";

import { Check, Copy } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { FormActions, Modal } from "@/components/ui/modal";
import { TextField } from "@/components/ui/text-field";
import { useFormatters } from "@/lib/use-formatters";
import type { PasswordLink } from "./types";

type PasswordLinkDialogProps = { name: string; link: PasswordLink; onClose: () => void };

export function PasswordLinkDialog({ name, link, onClose }: PasswordLinkDialogProps) {
  const t = useTranslations("Users");
  const commonT = useTranslations("Common");
  const format = useFormatters();
  const inputRef = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState(false);
  const Icon = copied ? Check : Copy;
  const address = `${window.location.origin}/set-password#${link.token}`;

  async function copy() {
    // Selected as well, so it can be copied by hand if the browser refuses.
    inputRef.current?.select();
    await navigator.clipboard?.writeText(address).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  }

  return (
    <Modal title={t("linkTitle", { name })} onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm">{t("linkText", { expires: format.dateTime(link.expiresAt) })}</p>
        <TextField ref={inputRef} label={t("link")} value={address} readOnly />
        <p role="status" className="sr-only">
          {copied && commonT("copied")}
        </p>
        <FormActions>
          <Button variant="secondary" onClick={onClose}>
            {commonT("done")}
          </Button>
          <Button onClick={copy}>
            <Icon aria-hidden className="size-4" />
            {commonT(copied ? "copied" : "copy")}
          </Button>
        </FormActions>
      </div>
    </Modal>
  );
}

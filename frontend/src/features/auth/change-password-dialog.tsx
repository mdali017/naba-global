"use client";

import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import type { SubmitEvent } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FormActions, Modal } from "@/components/ui/modal";
import { PasswordField } from "@/components/ui/password-field";
import { api } from "@/lib/api-client";
import { useApiErrorText } from "@/lib/use-api-error-text";

export function ChangePasswordDialog({ onClose }: { onClose: () => void }) {
  const t = useTranslations("Password");
  const commonT = useTranslations("Common");
  const errorText = useApiErrorText();
  const change = useMutation({
    mutationFn: (body: { currentPassword: string; newPassword: string }) =>
      api("/auth/change-password", { method: "POST", body }),
  });

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    change.mutate({
      currentPassword: String(form.get("currentPassword")),
      newPassword: String(form.get("newPassword")),
    });
  }

  if (change.isSuccess) {
    return (
      <Modal title={t("changeTitle")} onClose={onClose}>
        <p role="status" className="mb-6 text-sm">
          {t("changed")}
        </p>
        <FormActions>
          <Button onClick={onClose}>{commonT("done")}</Button>
        </FormActions>
      </Modal>
    );
  }

  return (
    <Modal title={t("changeTitle")} onClose={onClose}>
      <form method="post" onSubmit={submit} className="space-y-4">
        <PasswordField
          label={t("current")}
          name="currentPassword"
          autoComplete="current-password"
          required
        />
        <PasswordField
          label={t("new")}
          hint={t("rule")}
          name="newPassword"
          autoComplete="new-password"
          minLength={10}
          required
        />
        {change.isError && <Alert>{errorText(change.error)}</Alert>}
        <FormActions>
          <Button variant="secondary" onClick={onClose}>
            {commonT("cancel")}
          </Button>
          <Button type="submit" disabled={change.isPending}>
            {commonT(change.isPending ? "saving" : "save")}
          </Button>
        </FormActions>
      </form>
    </Modal>
  );
}

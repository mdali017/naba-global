"use client";

import { useTranslations } from "next-intl";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FormActions, Modal } from "@/components/ui/modal";
import { useApiErrorText } from "@/lib/use-api-error-text";
import { useSetUserActive } from "./api";
import type { User } from "./types";

export function DeactivateDialog({ user, onClose }: { user: User; onClose: () => void }) {
  const t = useTranslations("Users");
  const commonT = useTranslations("Common");
  const errorText = useApiErrorText();
  const setActive = useSetUserActive();

  return (
    <Modal title={t("deactivateTitle", { name: user.name })} onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm">{t("deactivateText")}</p>
        {setActive.isError && <Alert>{errorText(setActive.error)}</Alert>}
        <FormActions>
          <Button variant="secondary" onClick={onClose}>
            {commonT("cancel")}
          </Button>
          <Button
            variant="danger"
            disabled={setActive.isPending}
            onClick={() => setActive.mutate({ id: user.id, active: false }, { onSuccess: onClose })}
          >
            {t("deactivate")}
          </Button>
        </FormActions>
      </div>
    </Modal>
  );
}

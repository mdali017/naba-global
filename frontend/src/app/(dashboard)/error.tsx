"use client";

import { useTranslations } from "next-intl";
import { MessagePage } from "@/components/shared/message-page";
import { Button } from "@/components/ui/button";

export default function ErrorPage({ retry }: { error: Error; retry: () => void }) {
  const t = useTranslations("Errors");

  return (
    <MessagePage
      title={t("unexpectedTitle")}
      text={t("unexpectedText")}
      action={<Button onClick={retry}>{t("tryAgain")}</Button>}
    />
  );
}

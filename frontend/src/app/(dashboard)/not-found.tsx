import { useTranslations } from "next-intl";
import { MessagePage } from "@/components/shared/message-page";
import { ButtonLink } from "@/components/ui/button";

export default function NotFound() {
  const t = useTranslations("Errors");
  const moduleT = useTranslations("ModulePage");

  return (
    <MessagePage
      title={t("notFoundTitle")}
      text={t("notFoundText")}
      action={
        <ButtonLink variant="secondary" href="/">
          {moduleT("backToDashboard")}
        </ButtonLink>
      }
    />
  );
}

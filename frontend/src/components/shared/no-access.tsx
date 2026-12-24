import { useTranslations } from "next-intl";
import { ButtonLink } from "@/components/ui/button";
import { MessagePage } from "./message-page";
import { PageHeader } from "./page-header";

/** Shown instead of a page the user may not open. The API refuses the data as well. */
export function NoAccess({ title }: { title: string }) {
  const t = useTranslations("ModulePage");

  return (
    <>
      <PageHeader title={title} />
      <MessagePage
        title={t("noAccessTitle")}
        text={t("noAccessText")}
        action={
          <ButtonLink variant="secondary" href="/">
            {t("backToDashboard")}
          </ButtonLink>
        }
      />
    </>
  );
}

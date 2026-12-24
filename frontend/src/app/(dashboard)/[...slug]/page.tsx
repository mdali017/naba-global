import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { canOpen, findNavLink } from "@/components/layout/nav-items";
import { MessagePage } from "@/components/shared/message-page";
import { NoAccess } from "@/components/shared/no-access";
import { PageHeader } from "@/components/shared/page-header";
import { ButtonLink } from "@/components/ui/button";
import { requireSession } from "@/lib/session";

type Props = PageProps<"/[...slug]">;

const findLink = async (params: Props["params"]) => findNavLink(`/${(await params).slug.join("/")}`);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const link = await findLink(params);
  if (!link) return {};
  const t = await getTranslations("Nav");
  return { title: t(link.label) };
}

/** Stands in for menu items without a page. A real module route takes over automatically. */
export default async function UnbuiltModulePage({ params }: Props) {
  const link = await findLink(params);
  if (!link) notFound();

  const navT = await getTranslations("Nav");
  const t = await getTranslations("ModulePage");
  const allowed = canOpen(link, (await requireSession()).permissions);
  if (!allowed) return <NoAccess title={navT(link.label)} />;

  return (
    <>
      <PageHeader title={navT(link.label)} />
      <MessagePage
        title={t("notBuiltTitle")}
        text={t("notBuiltText", { phase: link.phase })}
        action={
          <ButtonLink variant="secondary" href="/">
            {t("backToDashboard")}
          </ButtonLink>
        }
      />
    </>
  );
}

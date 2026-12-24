import { useTranslations } from "next-intl";
import { TextLink } from "@/components/shared/text-link";
import { documentLinks } from "@/lib/document-links";
import { useSession } from "@/lib/session-context";
import type en from "@/messages/en.json";

type Source = { sourceType: string; sourceId: string; sourceNumber: string | null };

/** What was posted, in words. */
export function useSourceName() {
  const t = useTranslations("DocumentTypes");
  const openingT = useTranslations("Opening");
  return (sourceType: string) => {
    if (sourceType === "dealer" || sourceType === "supplier") return openingT("title");
    const key = sourceType as keyof typeof en.DocumentTypes;
    return t.has(key) ? t(key) : sourceType;
  };
}

/** The number of the document behind an entry, as a link for those who may open it. */
export function SourceLink({ sourceType, sourceId, sourceNumber }: Source) {
  const dealerT = useTranslations("Dealers");
  const supplierT = useTranslations("Suppliers");
  const { permissions } = useSession();
  const link = documentLinks[sourceType];
  // An opening balance has no number of its own, only the dealer or supplier it belongs to.
  const owner = sourceType === "dealer" ? dealerT("dealer") : supplierT("supplier");
  const text = sourceNumber ?? owner;
  if (!link || !permissions.includes(link.permission)) return text;
  return <TextLink href={`${link.path}/${sourceId}`}>{text}</TextLink>;
}

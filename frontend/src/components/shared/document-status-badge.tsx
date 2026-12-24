import { useTranslations } from "next-intl";
import { Badge, type Tone } from "@/components/ui/badge";

const tones = {
  DRAFT: "neutral",
  PENDING: "warning",
  APPROVED: "info",
  PARTLY_RECEIVED: "info",
  RECEIVED: "success",
  CLOSED: "neutral",
  POSTED: "success",
  REVERSED: "danger",
  CANCELLED: "danger",
} satisfies Record<string, Tone>;

export type DocumentStatus = keyof typeof tones;

export function DocumentStatusBadge({ status }: { status: DocumentStatus }) {
  const t = useTranslations("DocumentStatus");
  return <Badge tone={tones[status]}>{t(status)}</Badge>;
}

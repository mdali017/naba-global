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
  PARTLY_DELIVERED: "info",
  DELIVERED: "success",
  // Money from dealers.
  CLAIMED: "warning",
  PENDING_CLEARANCE: "warning",
  BOUNCED: "danger",
  REJECTED: "danger",
  // Invoices.
  OPEN: "info",
  OVERDUE: "danger",
  PAID: "success",
  // Commissions.
  ACCRUED: "warning",
  REVIEWED: "info",
  CREDITED: "success",
} satisfies Record<string, Tone>;

export type DocumentStatus = keyof typeof tones;

export function DocumentStatusBadge({
  status,
  label,
  tone,
}: {
  status: DocumentStatus;
  label?: string;
  tone?: Tone;
}) {
  const t = useTranslations("DocumentStatus");
  return <Badge tone={tone ?? tones[status]}>{label ?? t(status)}</Badge>;
}

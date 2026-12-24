import { useTranslations } from "next-intl";
import { Badge, type Tone } from "@/components/ui/badge";

const tones = {
  draft: "neutral",
  pending: "warning",
  approved: "info",
  partiallyDelivered: "info",
  delivered: "success",
  cancelled: "danger",
} satisfies Record<string, Tone>;

export type OrderStatus = keyof typeof tones;

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  const t = useTranslations("OrderStatus");
  return <Badge tone={tones[status]}>{t(status)}</Badge>;
}

import { useTranslations } from "next-intl";
import { Badge, type Tone } from "@/components/ui/badge";
import type { OrderDisplayStatus } from "./api";

const orderTones: Record<OrderDisplayStatus, Tone> = {
  PROCESSING: "info",
  COMPLETE: "success",
  CANCELLED: "danger",
};

export function OrderStatusBadge({ status }: { status: OrderDisplayStatus }) {
  const t = useTranslations("Orders.simpleStatus");
  return <Badge tone={orderTones[status]}>{t(status)}</Badge>;
}

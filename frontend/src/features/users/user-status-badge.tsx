import { useTranslations } from "next-intl";
import { Badge, type Tone } from "@/components/ui/badge";
import type { UserStatus } from "./types";

const tones: Record<UserStatus, Tone> = { active: "success", invited: "info", inactive: "neutral" };

export function UserStatusBadge({ status }: { status: UserStatus }) {
  const t = useTranslations("UserStatus");
  return <Badge tone={tones[status]}>{t(status)}</Badge>;
}

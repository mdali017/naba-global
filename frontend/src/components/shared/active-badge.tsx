import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";

export function ActiveBadge({ active }: { active: boolean }) {
  const t = useTranslations("UserStatus");
  return <Badge tone={active ? "success" : "neutral"}>{t(active ? "active" : "inactive")}</Badge>;
}

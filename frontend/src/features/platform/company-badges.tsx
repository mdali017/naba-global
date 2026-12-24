import { useTranslations } from "next-intl";
import { Badge, type Tone } from "@/components/ui/badge";
import type { Company } from "./api";

const accessTones: Record<Company["access"], Tone> = {
  full: "success",
  grace: "warning",
  readOnly: "danger",
};

export function StatusBadge({ status }: { status: Company["status"] }) {
  const t = useTranslations("CompanyStatus");
  return <Badge tone={status === "ACTIVE" ? "success" : "danger"}>{t(status)}</Badge>;
}

export function AccessBadge({ access }: { access: Company["access"] }) {
  const t = useTranslations("AccessStatus");
  return <Badge tone={accessTones[access]}>{t(access)}</Badge>;
}

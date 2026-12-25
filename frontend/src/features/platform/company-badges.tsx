import { useTranslations } from "next-intl";
import { Badge, type Tone } from "@/components/ui/badge";
import { useFormatters } from "@/lib/use-formatters";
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

/** Tells a restored copy from its original, which has the same name. */
export function CopyBadge({ copyOf }: Pick<Company, "copyOf">) {
  const t = useTranslations("Platform");
  const format = useFormatters();
  if (!copyOf) return null;
  return <Badge tone="info">{t("copyFrom", { time: format.dateTime(copyOf.takenAt) })}</Badge>;
}

export function AccessBadge({ access }: { access: Company["access"] }) {
  const t = useTranslations("AccessStatus");
  return <Badge tone={accessTones[access]}>{t(access)}</Badge>;
}

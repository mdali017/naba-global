import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NoAccess } from "@/components/shared/no-access";
import { AuditLogPage } from "@/features/audit-log/audit-log-page";
import { requireSession } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Nav");
  return { title: t("auditLog") };
}

export default async function Page() {
  const { permissions } = await requireSession();
  if (!permissions.includes("auditLog.view")) {
    return <NoAccess title={(await getTranslations("Nav"))("auditLog")} />;
  }
  return <AuditLogPage />;
}

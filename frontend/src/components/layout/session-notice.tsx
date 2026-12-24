"use client";

import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api-client";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";

/** Tells everyone in the company that the subscription ended, and support staff where they are. */
export function SessionNotice() {
  const t = useTranslations("SessionNotice");
  const format = useFormatters();
  const { access, paidUntil, isSupport } = useSession();
  const leave = useMutation({
    mutationFn: () => api("/platform/support/close", { method: "POST" }),
    // A full page load, so nothing of this company stays in memory.
    onSettled: () => window.location.assign(new URL("/platform", window.location.origin)),
  });

  if (isSupport) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 bg-info-soft px-4 py-3 text-sm text-info sm:px-6">
        <p>{t("support")}</p>
        <Button variant="secondary" disabled={leave.isPending} onClick={() => leave.mutate()}>
          {t("leave")}
        </Button>
      </div>
    );
  }
  if (access === "full" || !paidUntil) return null;
  return (
    <p className="bg-warning-soft px-4 py-3 text-sm text-warning sm:px-6">
      {t(access, { date: format.date(paidUntil) })}
    </p>
  );
}

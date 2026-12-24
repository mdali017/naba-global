"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ImageField } from "@/components/shared/image-field";
import { useSaveLogo } from "./api";

export function LogoField({ logoId, editable }: { logoId: string | null; editable: boolean }) {
  const t = useTranslations("Settings");
  const router = useRouter();
  const save = useSaveLogo();

  return (
    <ImageField
      src={logoId && `/api/v1/settings/logo?v=${logoId}`}
      alt={t("logo")}
      emptyText={t("noLogo")}
      editable={editable}
      pending={save.isPending}
      error={save.error}
      // The top bar shows the logo as well.
      onChange={(file) => save.mutate(file, { onSuccess: () => router.refresh() })}
    />
  );
}

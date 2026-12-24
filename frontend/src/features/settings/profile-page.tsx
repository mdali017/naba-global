"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type { SubmitEvent } from "react";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SelectField } from "@/components/ui/select-field";
import { TextAreaField } from "@/components/ui/text-area-field";
import { TextField } from "@/components/ui/text-field";
import { textOf } from "@/lib/form";
import { useSession } from "@/lib/session-context";
import { useApiErrorText } from "@/lib/use-api-error-text";
import { useFormatters } from "@/lib/use-formatters";
import { type Profile, useProfile, useSaveProfile } from "./api";
import { LogoField } from "./logo-field";
import { SettingsTabs } from "./settings-tabs";

export function ProfilePage() {
  const navT = useTranslations("Nav");
  const profile = useProfile();

  return (
    <>
      <PageHeader title={navT("settings")} />
      <SettingsTabs />
      <QueryState query={profile}>{(data) => <ProfileForm profile={data} />}</QueryState>
    </>
  );
}

function ProfileForm({ profile }: { profile: Profile }) {
  const t = useTranslations("Settings");
  const commonT = useTranslations("Common");
  const errorText = useApiErrorText();
  const format = useFormatters();
  const router = useRouter();
  const editable = useSession().permissions.includes("settings.create");
  const save = useSaveProfile();

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const optional = (name: string) => textOf(form, name) || null;
    save.mutate(
      {
        name: textOf(form, "name"),
        address: optional("address"),
        phone: optional("phone"),
        email: optional("email"),
        website: optional("website"),
        bin: optional("bin"),
        tin: optional("tin"),
        financialYearStart: Number(form.get("financialYearStart")),
        invoiceTerms: optional("invoiceTerms"),
        documentFooter: optional("documentFooter"),
      },
      // The top bar shows the company's name.
      { onSuccess: () => router.refresh() },
    );
  }

  return (
    <div className="space-y-4">
      <Card title={t("logo")}>
        <LogoField logoId={profile.logoId} editable={editable} />
      </Card>

      <form onSubmit={submit} onChange={() => save.reset()}>
        <fieldset disabled={!editable} className="space-y-4">
          <Card title={t("companyTab")}>
            <div className="grid gap-4 md:grid-cols-2">
              <TextField
                label={t("name")}
                name="name"
                defaultValue={profile.name}
                minLength={2}
                maxLength={150}
                required
              />
              <TextField
                label={t("phone")}
                name="phone"
                type="tel"
                defaultValue={profile.phone ?? ""}
                maxLength={60}
              />
              <TextField
                label={t("email")}
                name="email"
                type="email"
                defaultValue={profile.email ?? ""}
                maxLength={254}
              />
              <TextField
                label={t("website")}
                name="website"
                defaultValue={profile.website ?? ""}
                maxLength={200}
              />
              <TextAreaField
                label={t("address")}
                name="address"
                defaultValue={profile.address ?? ""}
                maxLength={500}
                className="md:col-span-2"
              />
              <TextField
                label={t("bin")}
                name="bin"
                inputMode="numeric"
                defaultValue={profile.bin ?? ""}
                maxLength={30}
              />
              <TextField
                label={t("tin")}
                name="tin"
                inputMode="numeric"
                defaultValue={profile.tin ?? ""}
                maxLength={30}
              />
              <SelectField
                label={t("financialYearStart")}
                name="financialYearStart"
                defaultValue={profile.financialYearStart}
                options={Array.from({ length: 12 }, (_, index) => ({
                  value: String(index + 1),
                  label: format.monthName(index + 1),
                }))}
              />
              <p className="self-end pb-2.5 text-sm text-muted">{t("fixed")}</p>
            </div>
          </Card>

          <Card title={t("documents")}>
            <div className="grid gap-4 md:grid-cols-2">
              <TextAreaField
                label={t("invoiceTerms")}
                name="invoiceTerms"
                defaultValue={profile.invoiceTerms ?? ""}
                maxLength={2000}
              />
              <TextAreaField
                label={t("documentFooter")}
                name="documentFooter"
                defaultValue={profile.documentFooter ?? ""}
                maxLength={500}
              />
            </div>
          </Card>

          {save.isError && <Alert>{errorText(save.error)}</Alert>}
          {editable && (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-end">
              <p role="status" className="text-sm text-success">
                {save.isSuccess && commonT("saved")}
              </p>
              <Button type="submit" disabled={save.isPending}>
                {commonT(save.isPending ? "saving" : "save")}
              </Button>
            </div>
          )}
        </fieldset>
      </form>
    </div>
  );
}

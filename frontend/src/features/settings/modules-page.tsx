"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { type SubmitEvent, useState } from "react";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { useSession } from "@/lib/session-context";
import { useApiErrorText } from "@/lib/use-api-error-text";
import { type ModuleSetting, useModules, useSaveModules } from "./api";
import { SettingsTabs } from "./settings-tabs";

export function ModulesPage() {
  const navT = useTranslations("Nav");
  const modules = useModules();
  return (
    <>
      <PageHeader title={navT("settings")} />
      <SettingsTabs />
      <QueryState query={modules}>{(data) => <ModulesForm modules={data} />}</QueryState>
    </>
  );
}

function ModulesForm({ modules }: { modules: ModuleSetting[] }) {
  const t = useTranslations("Settings");
  const navT = useTranslations("Nav");
  const commonT = useTranslations("Common");
  const errorText = useApiErrorText();
  const router = useRouter();
  const editable = useSession().permissions.includes("settings.create");
  const save = useSaveModules();
  const [hidden, setHidden] = useState(
    modules.filter((entry) => entry.hidden).map((entry) => entry.module),
  );

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    // The menu is made on the server.
    save.mutate(hidden, { onSuccess: () => router.refresh() });
  }

  return (
    <form onSubmit={submit}>
      <Card title={t("modulesTab")}>
        <p className="mb-3 max-w-2xl text-sm text-muted">{t("modulesText")}</p>
        {modules.map(({ module, inPlan }) => (
          <Checkbox
            key={module}
            label={navT(module as "production") + (inPlan ? "" : ` (${t("notInPlan")})`)}
            checked={inPlan && !hidden.includes(module)}
            disabled={!editable || !inPlan}
            onChange={(event) => {
              save.reset();
              setHidden(
                event.target.checked
                  ? hidden.filter((name) => name !== module)
                  : [...hidden, module],
              );
            }}
          />
        ))}
        {save.isError && <Alert>{errorText(save.error)}</Alert>}
        {editable && (
          <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-end">
            <p role="status" className="text-sm text-success">
              {save.isSuccess && commonT("saved")}
            </p>
            <Button type="submit" disabled={save.isPending}>
              {commonT(save.isPending ? "saving" : "save")}
            </Button>
          </div>
        )}
      </Card>
    </form>
  );
}

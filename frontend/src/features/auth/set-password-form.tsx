"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { type SubmitEvent, useSyncExternalStore } from "react";
import { QueryState } from "@/components/shared/query-state";
import { Alert } from "@/components/ui/alert";
import { Button, ButtonLink } from "@/components/ui/button";
import { PasswordField } from "@/components/ui/password-field";
import { TextField } from "@/components/ui/text-field";
import { api } from "@/lib/api-client";
import { useApiErrorText } from "@/lib/use-api-error-text";

function onHashChange(update: () => void) {
  window.addEventListener("hashchange", update);
  return () => window.removeEventListener("hashchange", update);
}

/** The secret is after the # of the address: browsers never send that part to a server. */
const useLinkToken = () =>
  useSyncExternalStore(
    onHashChange,
    () => window.location.hash.slice(1),
    () => undefined,
  );

export function SetPasswordForm() {
  const t = useTranslations("Password");
  const loginT = useTranslations("Login");
  const commonT = useTranslations("Common");
  const errorText = useApiErrorText();
  const token = useLinkToken();

  const owner = useQuery({
    queryKey: ["password-link", token],
    queryFn: () =>
      api<{ name: string; email: string }>("/auth/password-link", { method: "POST", body: { token } }),
    enabled: Boolean(token),
    staleTime: Infinity,
  });
  const save = useMutation({
    mutationFn: (password: string) =>
      api("/auth/set-password", { method: "POST", body: { token, password } }),
  });

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    save.mutate(String(new FormData(event.currentTarget).get("password")));
  }

  if (token === "") return <Alert>{t("incompleteLink")}</Alert>;

  if (save.isSuccess) {
    return (
      <div className="space-y-6">
        <p role="status">{t("saved")}</p>
        <ButtonLink href="/login" className="w-full">
          {loginT("signIn")}
        </ButtonLink>
      </div>
    );
  }

  return (
    <QueryState query={owner}>
      {({ email }) => (
        <form method="post" onSubmit={submit} className="space-y-4">
          <TextField
            label={loginT("email")}
            type="email"
            autoComplete="username"
            value={email}
            readOnly
          />
          <PasswordField
            label={t("new")}
            hint={t("rule")}
            name="password"
            autoComplete="new-password"
            minLength={10}
            required
          />
          {save.isError && <Alert>{errorText(save.error)}</Alert>}
          <Button type="submit" disabled={save.isPending} className="w-full">
            {commonT(save.isPending ? "saving" : "save")}
          </Button>
        </form>
      )}
    </QueryState>
  );
}

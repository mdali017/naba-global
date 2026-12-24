"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { type SubmitEvent, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { PasswordField } from "@/components/ui/password-field";
import { TextField } from "@/components/ui/text-field";
import { api } from "@/lib/api-client";
import { useApiErrorText } from "@/lib/use-api-error-text";

export function LoginForm({ next }: { next: string }) {
  const t = useTranslations("Login");
  const errorText = useApiErrorText();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  async function signIn(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError(undefined);
    try {
      await api("/auth/login", {
        method: "POST",
        body: { email: form.get("email"), password: form.get("password") },
      });
      router.replace(next);
    } catch (reason) {
      setError(errorText(reason));
      setPending(false);
    }
  }

  return (
    // "post" keeps the password out of the address bar if scripts have not loaded yet.
    <form method="post" onSubmit={signIn} className="space-y-4">
      <TextField
        label={t("email")}
        name="email"
        type="email"
        autoComplete="username"
        autoCapitalize="none"
        maxLength={254}
        required
      />
      <PasswordField label={t("password")} name="password" autoComplete="current-password" required />
      {error && <Alert>{error}</Alert>}
      <Button type="submit" disabled={pending} className="w-full">
        {t(pending ? "signingIn" : "signIn")}
      </Button>
    </form>
  );
}

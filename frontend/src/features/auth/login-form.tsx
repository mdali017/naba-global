"use client";

import { Eye, EyeOff } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { type SubmitEvent, useState } from "react";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/text-field";
import { api } from "@/lib/api-client";
import { useApiErrorText } from "@/lib/use-api-error-text";

export function LoginForm({ next }: { next: string }) {
  const t = useTranslations("Login");
  const errorText = useApiErrorText();
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const EyeIcon = showPassword ? EyeOff : Eye;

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
      <TextField
        label={t("password")}
        name="password"
        type={showPassword ? "text" : "password"}
        autoComplete="current-password"
        maxLength={128}
        required
        action={
          <button
            type="button"
            aria-label={t(showPassword ? "hidePassword" : "showPassword")}
            onClick={() => setShowPassword(!showPassword)}
            className="grid size-11 place-items-center rounded-lg text-muted hover:text-text"
          >
            <EyeIcon aria-hidden className="size-5" />
          </button>
        }
      />
      {error && (
        <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2.5 text-sm text-danger">
          {error}
        </p>
      )}
      <Button type="submit" disabled={pending} className="w-full">
        {t(pending ? "signingIn" : "signIn")}
      </Button>
    </form>
  );
}

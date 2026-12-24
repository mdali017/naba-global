"use client";

import { KeyRound, LogOut } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ChangePasswordDialog } from "@/features/auth/change-password-dialog";
import { api, ApiError } from "@/lib/api-client";
import type { Theme } from "@/lib/preferences";
import { useSession } from "@/lib/session-context";
import { useApiErrorText } from "@/lib/use-api-error-text";
import { useRoleName } from "@/lib/use-role-name";
import { LanguageToggle } from "./language-toggle";
import { ThemeToggle } from "./theme-toggle";

type UserMenuProps = { theme: Theme; onToggleTheme: () => void };

/** On phones it also holds the language and theme switches, which do not fit in the top bar. */
export function UserMenu({ theme, onToggleTheme }: UserMenuProps) {
  const t = useTranslations("App");
  const roleName = useRoleName();
  const errorText = useApiErrorText();
  const { user, role } = useSession();
  const [error, setError] = useState<string>();
  const [changingPassword, setChangingPassword] = useState(false);

  async function signOut() {
    try {
      await api("/auth/logout", { method: "POST" });
    } catch (reason) {
      const alreadySignedOut = reason instanceof ApiError && reason.status === 401;
      if (!alreadySignedOut) return setError(errorText(reason));
    }
    // A full page load, so nothing of this user stays in memory.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/login");
  }

  return (
    <>
      <button
        type="button"
        popoverTarget="user-menu"
        aria-label={t("accountMenu", { name: user.name })}
        className="grid size-11 shrink-0 place-items-center rounded-lg hover:bg-surface-hover"
      >
        <span
          aria-hidden
          className="grid size-9 place-items-center rounded-full bg-neutral-soft font-semibold uppercase"
        >
          {[...user.name][0]}
        </span>
      </button>

      <div
        id="user-menu"
        popover="auto"
        className="fixed inset-auto top-17 right-4 w-72 max-w-[calc(100vw-2rem)] rounded-xl border border-border bg-surface p-4 text-text shadow-lg sm:right-6"
      >
        <p className="font-semibold wrap-anywhere">{user.name}</p>
        <p className="text-sm text-muted wrap-anywhere">{user.email}</p>
        <p className="mt-1 text-sm text-muted">{roleName(role.name, role.key)}</p>
        <div className="mt-4 flex items-center justify-between sm:hidden">
          <LanguageToggle />
          <ThemeToggle theme={theme} onToggle={onToggleTheme} />
        </div>
        {error && (
          <p role="alert" className="mt-4 text-sm text-danger">
            {error}
          </p>
        )}
        <Button
          variant="secondary"
          popoverTarget="user-menu"
          popoverTargetAction="hide"
          onClick={() => setChangingPassword(true)}
          className="mt-4 w-full"
        >
          <KeyRound aria-hidden className="size-4" />
          {t("changePassword")}
        </Button>
        <Button variant="secondary" onClick={signOut} className="mt-2 w-full">
          <LogOut aria-hidden className="size-4" />
          {t("signOut")}
        </Button>
      </div>

      {changingPassword && <ChangePasswordDialog onClose={() => setChangingPassword(false)} />}
    </>
  );
}

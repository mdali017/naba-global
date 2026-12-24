"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { type SubmitEvent, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { FormActions, Modal } from "@/components/ui/modal";
import { SelectField } from "@/components/ui/select-field";
import { TextField } from "@/components/ui/text-field";
import { useMasters } from "@/features/masters/api";
import { useSession } from "@/lib/session-context";
import { useApiErrorText } from "@/lib/use-api-error-text";
import { useRoleName } from "@/lib/use-role-name";
import { useCreatePasswordLink, useCreateUser, useSetUserActive, useUpdateUser } from "./api";
import type { PasswordLink, Role, User } from "./types";

type UserDialogProps = {
  /** Leave out to add a new user. */
  user?: User;
  roles: Role[];
  onClose: () => void;
  onLink: (name: string, link: PasswordLink) => void;
  onDeactivate: (user: User) => void;
};

export function UserDialog({ user, roles, onClose, onLink, onDeactivate }: UserDialogProps) {
  const t = useTranslations("Users");
  const commonT = useTranslations("Common");
  const errorText = useApiErrorText();
  const roleName = useRoleName();
  const router = useRouter();
  const own = useSession().user.id === user?.id;

  const [roleId, setRoleId] = useState(user?.role.id ?? "");
  const limited = roles.find((role) => role.id === roleId)?.assignedOnly ?? false;
  const territories = useMasters("territory");
  const chosen = new Set(user?.territories.map((territory) => territory.id));

  const create = useCreateUser();
  const update = useUpdateUser();
  const setActive = useSetUserActive();
  const createLink = useCreatePasswordLink();
  const actions = [create, update, setActive, createLink];
  const pending = actions.some((action) => action.isPending);
  const error = actions.find((action) => action.isError)?.error;

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name"));
    const email = String(form.get("email"));
    const territoryIds = limited ? form.getAll("territoryIds").map(String) : [];
    for (const action of actions) action.reset();

    if (user) {
      update.mutate(
        { id: user.id, name, email, roleId, territoryIds },
        {
          onSuccess: () => {
            // The top bar shows the user's own name.
            if (own) router.refresh();
            onClose();
          },
        },
      );
    } else {
      create.mutate(
        { name, email, roleId, territoryIds },
        { onSuccess: ({ passwordLink }) => onLink(name, passwordLink) },
      );
    }
  }

  return (
    <Modal title={user ? t("editUser", { name: user.name }) : t("addUser")} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <TextField
          label={t("name")}
          name="name"
          defaultValue={user?.name}
          minLength={2}
          maxLength={100}
          autoComplete="off"
          required
        />
        <TextField
          label={t("email")}
          hint={t("emailHint")}
          name="email"
          type="email"
          defaultValue={user?.email}
          maxLength={254}
          autoComplete="off"
          autoCapitalize="none"
          required
        />
        <SelectField
          label={t("role")}
          hint={own ? t("ownRoleHint") : undefined}
          value={roleId}
          onChange={(event) => setRoleId(event.target.value)}
          disabled={own}
          required
          options={[
            ...(user ? [] : [{ value: "", label: t("chooseRole") }]),
            ...roles.map((role) => ({
              value: role.id,
              label: roleName(role.name, role.systemKey),
            })),
          ]}
        />

        {limited && (
          <fieldset>
            <legend className="text-sm font-medium">{t("territories")}</legend>
            <p className="mt-1 text-sm text-muted">
              {t(territories.data?.length === 0 ? "noTerritories" : "territoriesHint")}
            </p>
            <div className="mt-1 grid grid-cols-2 gap-x-4">
              {territories.data
                ?.filter(({ id, isActive }) => isActive || chosen.has(id))
                .map(({ id, name }) => (
                  <Checkbox
                    key={id}
                    label={name}
                    name="territoryIds"
                    value={id}
                    defaultChecked={chosen.has(id)}
                  />
                ))}
            </div>
          </fieldset>
        )}

        {user && !own && (
          <div className="border-t border-border pt-4">
            <h3 className="mb-2 text-sm font-medium">{t("access")}</h3>
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
              {user.status === "inactive" ? (
                <Button
                  variant="secondary"
                  disabled={pending}
                  onClick={() =>
                    setActive.mutate({ id: user.id, active: true }, { onSuccess: onClose })
                  }
                >
                  {t("activate")}
                </Button>
              ) : (
                <>
                  <Button
                    variant="secondary"
                    disabled={pending}
                    onClick={() =>
                      createLink.mutate(user.id, { onSuccess: (link) => onLink(user.name, link) })
                    }
                  >
                    {t("newLink")}
                  </Button>
                  <Button variant="danger" disabled={pending} onClick={() => onDeactivate(user)}>
                    {t("deactivate")}
                  </Button>
                </>
              )}
            </div>
          </div>
        )}

        {error && <Alert>{errorText(error)}</Alert>}
        <FormActions>
          <Button variant="secondary" onClick={onClose}>
            {commonT("cancel")}
          </Button>
          <Button type="submit" disabled={pending}>
            {commonT(create.isPending || update.isPending ? "saving" : "save")}
          </Button>
        </FormActions>
      </form>
    </Modal>
  );
}

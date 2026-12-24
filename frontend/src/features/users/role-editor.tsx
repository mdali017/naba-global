"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { type SubmitEvent, useState } from "react";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { Alert } from "@/components/ui/alert";
import { Button, ButtonLink } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { FormActions, Modal } from "@/components/ui/modal";
import { TextField } from "@/components/ui/text-field";
import { useSession } from "@/lib/session-context";
import { useApiErrorText } from "@/lib/use-api-error-text";
import { useRoleName } from "@/lib/use-role-name";
import { holdsAll } from "./access";
import { useDeleteRole, usePermissionModules, useRole, useSaveRole } from "./api";
import { PermissionPicker } from "./permission-picker";
import type { PermissionModule, Role } from "./types";

export function NewRolePage() {
  const t = useTranslations("RolePages");
  const modules = usePermissionModules();

  return (
    <>
      <PageHeader title={t("addRole")} />
      <QueryState query={modules}>{(items) => <RoleForm modules={items} />}</QueryState>
    </>
  );
}

export function EditRolePage({ id }: { id: string }) {
  const t = useTranslations("RolePages");
  const roleName = useRoleName();
  const modules = usePermissionModules();
  const role = useRole(id);

  return (
    <>
      <PageHeader title={role.data ? roleName(role.data.name, role.data.systemKey) : t("role")} />
      <QueryState query={role}>
        {(loaded) => (
          <QueryState query={modules}>
            {(items) => <RoleForm key={loaded.id} role={loaded} modules={items} />}
          </QueryState>
        )}
      </QueryState>
    </>
  );
}

function RoleForm({ role, modules }: { role?: Role; modules: PermissionModule[] }) {
  const t = useTranslations("RolePages");
  const commonT = useTranslations("Common");
  const errorText = useApiErrorText();
  const roleName = useRoleName();
  const router = useRouter();
  const { permissions } = useSession();
  const [assignedOnly, setAssignedOnly] = useState(role?.assignedOnly ?? false);
  const [selected, setSelected] = useState(role?.permissions ?? []);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const save = useSaveRole(role?.id);

  const isAdmin = role?.systemKey === "admin";
  const beyondOwn = role !== undefined && !holdsAll(permissions, role);
  const editable = permissions.includes("users.create") && !isAdmin && !beyondOwn;

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    // The API knows a built-in role by its own name, not by the translated one.
    const name = role?.systemKey
      ? role.name
      : String(new FormData(event.currentTarget).get("name"));
    save.mutate(
      { name, permissions: selected, assignedOnly },
      {
        onSuccess: () => {
          router.push("/users/roles");
          // The menu depends on the user's own role, which may be this one.
          router.refresh();
        },
      },
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="rounded-xl border border-border bg-surface p-4 sm:p-5">
        <TextField
          label={t("name")}
          hint={role?.systemKey ? t("builtInHint") : undefined}
          name="name"
          defaultValue={role && roleName(role.name, role.systemKey)}
          minLength={2}
          maxLength={60}
          autoComplete="off"
          disabled={!editable || Boolean(role?.systemKey)}
          required
          className="max-w-md"
        />
        <div className="mt-4">
          <Checkbox
            label={t("assignedOnly")}
            checked={assignedOnly}
            disabled={!editable}
            onChange={(event) => setAssignedOnly(event.target.checked)}
          />
          <p className="text-sm text-muted">{t("assignedOnlyHint")}</p>
        </div>
        {isAdmin && <p className="mt-4 text-sm">{t("adminHint")}</p>}
        {beyondOwn && <p className="mt-4 text-sm">{t("beyondOwnHint")}</p>}
      </div>

      <PermissionPicker
        modules={modules}
        selected={selected}
        available={permissions}
        disabled={!editable}
        onChange={setSelected}
      />

      {save.isError && <Alert>{errorText(save.error)}</Alert>}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
        <div className="flex flex-col">
          {editable && role && !role.systemKey && (
            <Button variant="danger" onClick={() => setConfirmingDelete(true)}>
              {t("delete")}
            </Button>
          )}
        </div>
        <FormActions>
          <ButtonLink variant="secondary" href="/users/roles">
            {commonT(editable ? "cancel" : "back")}
          </ButtonLink>
          {editable && (
            <Button type="submit" disabled={save.isPending || selected.length === 0}>
              {commonT(save.isPending ? "saving" : "save")}
            </Button>
          )}
        </FormActions>
      </div>

      {confirmingDelete && role && (
        <DeleteRoleDialog role={role} onClose={() => setConfirmingDelete(false)} />
      )}
    </form>
  );
}

function DeleteRoleDialog({ role, onClose }: { role: Role; onClose: () => void }) {
  const t = useTranslations("RolePages");
  const commonT = useTranslations("Common");
  const errorText = useApiErrorText();
  const router = useRouter();
  const remove = useDeleteRole();

  return (
    <Modal title={t("deleteTitle", { name: role.name })} onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm">{t("deleteText")}</p>
        {remove.isError && <Alert>{errorText(remove.error)}</Alert>}
        <FormActions>
          <Button variant="secondary" onClick={onClose}>
            {commonT("cancel")}
          </Button>
          <Button
            variant="danger"
            disabled={remove.isPending}
            onClick={() =>
              remove.mutate(role.id, { onSuccess: () => router.push("/users/roles") })
            }
          >
            {t("delete")}
          </Button>
        </FormActions>
      </div>
    </Modal>
  );
}

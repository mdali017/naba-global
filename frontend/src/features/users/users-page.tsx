"use client";

import clsx from "clsx";
import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { type Column, DataTable } from "@/components/shared/data-table";
import { FilterBar } from "@/components/shared/filter-bar";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { QueryState } from "@/components/shared/query-state";
import { Button } from "@/components/ui/button";
import { SelectField } from "@/components/ui/select-field";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import { useListParams } from "@/lib/use-list-params";
import { useRoleName } from "@/lib/use-role-name";
import { holdsAll } from "./access";
import { useRoles, useUsers } from "./api";
import { DeactivateDialog } from "./deactivate-dialog";
import { PasswordLinkDialog } from "./password-link-dialog";
import { SectionTabs } from "./section-tabs";
import { type PasswordLink, type User, userStatuses } from "./types";
import { UserDialog } from "./user-dialog";
import { UserStatusBadge } from "./user-status-badge";

type OpenDialog =
  | { type: "form"; user?: User }
  | { type: "deactivate"; user: User }
  | { type: "link"; name: string; link: PasswordLink };

const sortOptions = ["name:asc", "name:desc", "createdAt:desc", "createdAt:asc", "role:asc"] as const;

export function UsersPage() {
  const t = useTranslations("Users");
  const navT = useTranslations("Nav");
  const listT = useTranslations("List");
  const statusT = useTranslations("UserStatus");
  const commonT = useTranslations("Common");
  const format = useFormatters();
  const roleName = useRoleName();
  const { permissions } = useSession();
  const [params, change] = useListParams();
  const [dialog, setDialog] = useState<OpenDialog>();
  const users = useUsers(params);
  const roles = useRoles();

  const canChange = permissions.includes("users.create");
  const reachable = new Set(
    roles.data?.filter((role) => holdsAll(permissions, role)).map((role) => role.id),
  );
  const filtered = ["search", "status", "roleId"].some((name) => params.has(name));

  const columns: Column<User>[] = [
    {
      key: "name",
      header: t("name"),
      cell: (user) => (
        <>
          <span className="block">{user.name}</span>
          <span className="block font-normal text-muted">{user.email}</span>
        </>
      ),
    },
    { key: "role", header: t("role"), cell: ({ role }) => roleName(role.name, role.systemKey) },
    { key: "status", header: t("status"), cell: (user) => <UserStatusBadge status={user.status} /> },
    {
      key: "createdAt",
      header: t("added"),
      nowrap: true,
      cell: (user) => format.date(user.createdAt),
    },
  ];
  if (canChange) {
    columns.push({
      key: "actions",
      header: t("actions"),
      align: "end",
      cell: (user) =>
        reachable.has(user.role.id) && (
          <Button
            variant="secondary"
            aria-label={t("editUser", { name: user.name })}
            onClick={() => setDialog({ type: "form", user })}
          >
            {commonT("edit")}
          </Button>
        ),
    });
  }

  return (
    <>
      <PageHeader
        title={navT("users")}
        actions={
          canChange && (
            <Button disabled={!roles.data} onClick={() => setDialog({ type: "form" })}>
              <Plus aria-hidden className="size-4" />
              {t("addUser")}
            </Button>
          )
        }
      />
      <SectionTabs />

      <section
        aria-label={t("usersTab")}
        className="rounded-xl border border-border bg-surface p-4 sm:p-5"
      >
        <FilterBar
          search={params.get("search") ?? ""}
          searchHint={t("searchHint")}
          onSearch={(search) => change({ search })}
        >
          <SelectField
            label={t("status")}
            value={params.get("status") ?? ""}
            onChange={(event) => change({ status: event.target.value })}
            options={[
              { value: "", label: listT("all") },
              ...userStatuses.map((status) => ({ value: status, label: statusT(status) })),
            ]}
          />
          <SelectField
            label={t("role")}
            value={params.get("roleId") ?? ""}
            onChange={(event) => change({ roleId: event.target.value })}
            options={[
              { value: "", label: listT("all") },
              ...(roles.data ?? []).map((role) => ({
                value: role.id,
                label: roleName(role.name, role.systemKey),
              })),
            ]}
          />
          <SelectField
            label={listT("sortBy")}
            value={`${params.get("sort") ?? "name"}:${params.get("order") ?? "asc"}`}
            onChange={(event) => {
              const [sort = "", order = ""] = event.target.value.split(":");
              change({ sort, order });
            }}
            options={sortOptions.map((value) => ({ value, label: t(`sort.${value}`) }))}
          />
        </FilterBar>

        <QueryState query={users}>
          {(data) => (
            <div
              aria-busy={users.isPlaceholderData}
              className={clsx("transition-opacity", users.isPlaceholderData && "opacity-60")}
            >
              <DataTable
                caption={t("usersTab")}
                columns={columns}
                rows={data.rows}
                rowKey={(user) => user.id}
                emptyText={listT("noMatches")}
              />
              {data.rows.length === 0 && filtered && (
                <div className="flex justify-center">
                  <Button
                    variant="secondary"
                    onClick={() => change({ search: "", status: "", roleId: "" })}
                  >
                    {listT("clearFilters")}
                  </Button>
                </div>
              )}
              <Pagination data={data} onPage={(page) => change({ page: String(page) })} />
            </div>
          )}
        </QueryState>
      </section>

      {dialog?.type === "form" && (
        <UserDialog
          user={dialog.user}
          roles={(roles.data ?? []).filter((role) => reachable.has(role.id))}
          onClose={() => setDialog(undefined)}
          onLink={(name, link) => setDialog({ type: "link", name, link })}
          onDeactivate={(user) => setDialog({ type: "deactivate", user })}
        />
      )}
      {dialog?.type === "deactivate" && (
        <DeactivateDialog user={dialog.user} onClose={() => setDialog(undefined)} />
      )}
      {dialog?.type === "link" && (
        <PasswordLinkDialog
          name={dialog.name}
          link={dialog.link}
          onClose={() => setDialog(undefined)}
        />
      )}
    </>
  );
}

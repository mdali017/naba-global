"use client";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { type Column, DataTable } from "@/components/shared/data-table";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import { useRoleName } from "@/lib/use-role-name";
import { useRoles } from "./api";
import { SectionTabs } from "./section-tabs";
import type { Role } from "./types";

export function RolesPage() {
  const t = useTranslations("RolePages");
  const usersT = useTranslations("Users");
  const navT = useTranslations("Nav");
  const tableT = useTranslations("Table");
  const format = useFormatters();
  const roleName = useRoleName();
  const { permissions } = useSession();
  const roles = useRoles();
  const nameOf = (role: Role) => roleName(role.name, role.systemKey);

  const columns: Column<Role>[] = [
    { key: "name", header: t("name"), cell: nameOf },
    {
      key: "type",
      header: t("type"),
      cell: (role) => <Badge>{t(role.systemKey ? "builtIn" : "custom")}</Badge>,
    },
    {
      key: "users",
      header: t("userCount"),
      align: "end",
      cell: (role) => format.number(role.userCount),
    },
    {
      key: "actions",
      header: usersT("actions"),
      align: "end",
      cell: (role) => (
        <ButtonLink
          variant="secondary"
          href={`/users/roles/${role.id}`}
          aria-label={t("openRole", { name: nameOf(role) })}
        >
          {t("permissions")}
        </ButtonLink>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title={navT("users")}
        actions={
          permissions.includes("users.create") && (
            <ButtonLink href="/users/roles/new">
              <Plus aria-hidden className="size-4" />
              {t("addRole")}
            </ButtonLink>
          )
        }
      />
      <SectionTabs />
      <section
        aria-label={usersT("rolesTab")}
        className="rounded-xl border border-border bg-surface p-4 sm:p-5"
      >
        <QueryState query={roles}>
          {(rows) => (
            <DataTable
              caption={usersT("rolesTab")}
              columns={columns}
              rows={rows}
              rowKey={(role) => role.id}
              emptyText={tableT("empty")}
            />
          )}
        </QueryState>
      </section>
    </>
  );
}

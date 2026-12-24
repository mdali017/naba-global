"use client";

import { useTranslations } from "next-intl";
import { navGroups, type NavLabel } from "@/components/layout/nav-items";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { togglePermission } from "./access";
import type { PermissionModule } from "./types";

type PermissionPickerProps = {
  modules: PermissionModule[];
  selected: string[];
  /** What the signed-in user may give out. */
  available: string[];
  disabled: boolean;
  onChange: (selected: string[]) => void;
};

/** Every module with its actions, in the same groups as the menu. */
export function PermissionPicker(props: PermissionPickerProps) {
  const { modules, selected, available, disabled, onChange } = props;
  const t = useTranslations("Permissions");
  const navT = useTranslations("Nav");

  const inMenu = new Set<string>(navGroups.flatMap((group) => group.links.map(({ label }) => label)));
  const groups = [
    { title: t("general"), items: modules.filter(({ module }) => !inMenu.has(module)) },
    ...navGroups.map((group) => ({
      title: navT(group.label),
      items: modules.filter(({ module }) => group.links.some(({ label }) => label === module)),
    })),
  ];

  function moduleName(module: string) {
    const key = `modules.${module}` as "modules.cost";
    if (t.has(key)) return t(key);
    return navT.has(module as NavLabel) ? navT(module as NavLabel) : module;
  }

  return groups.map((group) => (
    <Card key={group.title} title={group.title}>
      <div className="divide-y divide-border">
        {group.items.map(({ module, actions }) => (
          <fieldset
            key={module}
            className="py-3 first:pt-0 last:pb-0 md:grid md:grid-cols-[14rem_1fr] md:items-center md:gap-4"
          >
            {/* A legend cannot be a grid item, so the visible name is a separate element. */}
            <legend className="sr-only">{moduleName(module)}</legend>
            <p aria-hidden className="text-sm font-medium">
              {moduleName(module)}
            </p>
            <div className="grid grid-cols-2 gap-x-4 sm:flex sm:flex-wrap sm:gap-x-6">
              {actions.map((action) => {
                const permission = `${module}.${action}`;
                return (
                  <Checkbox
                    key={action}
                    label={t(`actions.${action as "view"}`)}
                    checked={selected.includes(permission)}
                    disabled={disabled || !available.includes(permission)}
                    onChange={(event) =>
                      onChange(togglePermission(selected, permission, event.target.checked))
                    }
                  />
                );
              })}
            </div>
          </fieldset>
        ))}
      </div>
    </Card>
  ));
}

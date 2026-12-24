import type { Role } from "./types";

/**
 * The API lets nobody give out or change access they do not have themselves.
 * The screens use the same rule to leave out what would be refused.
 */
export const holdsAll = (own: string[], role: Pick<Role, "permissions">) =>
  role.permissions.every((permission) => own.includes(permission));

/** Doing anything in a module needs seeing it, so "view" switches on and off with the rest. */
export function togglePermission(selected: string[], permission: string, on: boolean) {
  const [module, action] = permission.split(".");
  const view = `${module}.view`;
  if (on) return [...new Set([...selected, view, permission])];
  if (action === "view") return selected.filter((item) => !item.startsWith(`${module}.`));
  return selected.filter((item) => item !== permission);
}

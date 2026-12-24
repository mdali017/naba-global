import type { Permission } from "../../config/permissions.js";
import { AppError } from "../../lib/errors.js";
import { type Db, isForeignKeyViolation, isUniqueViolation, prisma } from "../../lib/prisma.js";
import { type RequestMeta, writeAudit } from "../../services/audit.service.js";
import type { AuthContext } from "../auth/auth.repository.js";
import * as repository from "./roles.repository.js";
import type { RoleInput } from "./roles.schema.js";

/**
 * Nobody can give out, change or take away access they do not have themselves.
 * Without this, a user who may only manage users could make themselves an admin.
 */
export function assertHoldsAll(
  auth: AuthContext,
  { permissions, assignedOnly }: { permissions: string[]; assignedOnly: boolean },
) {
  const holds = permissions.every((name) => auth.permissions.includes(name as Permission));
  // Someone limited to their own dealers cannot open all dealers to others either.
  if (holds && (assignedOnly || !auth.assignedOnly)) return;
  throw new AppError(403, "FORBIDDEN", "This goes beyond your own permissions");
}

export async function getRole(db: Db, companyId: string, id: string) {
  const role = await repository.findRole(db, companyId, id);
  if (!role) throw new AppError(404, "NOT_FOUND", "Role not found");
  return role;
}

const nameTaken = () => new AppError(409, "NAME_TAKEN", "Another role already has this name");
const builtIn = () => new AppError(409, "BUILT_IN_ROLE", "This part of a built-in role is fixed");

export async function createRole(auth: AuthContext, input: RoleInput, meta: RequestMeta) {
  assertHoldsAll(auth, input);
  const { companyId, userId } = auth;

  try {
    return await prisma.$transaction(async (tx) => {
      const { id } = await repository.createRole(tx, companyId, input);
      await writeAudit(
        tx,
        {
          companyId,
          actorId: userId,
          action: "role.create",
          targetType: "role",
          targetId: id,
          after: input,
        },
        meta,
      );
      return { id };
    });
  } catch (error) {
    throw isUniqueViolation(error) ? nameTaken() : error;
  }
}

/** The admin role is fixed, so a company cannot lock itself out. Built-in names are translated. */
export async function updateRole(
  auth: AuthContext,
  id: string,
  input: RoleInput,
  meta: RequestMeta,
) {
  const { companyId, userId } = auth;

  try {
    await prisma.$transaction(async (tx) => {
      await repository.lockRole(tx, companyId, id);
      const role = await getRole(tx, companyId, id);
      const { name, permissions, assignedOnly, systemKey } = role;
      if (systemKey === "admin" || (systemKey && input.name !== name)) throw builtIn();
      assertHoldsAll(auth, role);
      assertHoldsAll(auth, input);

      await repository.updateRole(tx, companyId, id, input);
      await writeAudit(
        tx,
        {
          companyId,
          actorId: userId,
          action: "role.update",
          targetType: "role",
          targetId: id,
          before: { name, permissions, assignedOnly },
          after: input,
        },
        meta,
      );
    });
  } catch (error) {
    throw isUniqueViolation(error) ? nameTaken() : error;
  }
}

export async function deleteRole(auth: AuthContext, id: string, meta: RequestMeta) {
  const { companyId, userId } = auth;
  const inUse = () => new AppError(409, "ROLE_IN_USE", "Some users still have this role");

  try {
    await prisma.$transaction(async (tx) => {
      const role = await getRole(tx, companyId, id);
      const { name, permissions, systemKey, userCount } = role;
      if (systemKey) throw builtIn();
      if (userCount > 0) throw inUse();
      assertHoldsAll(auth, role);

      await repository.deleteRole(tx, companyId, id);
      await writeAudit(
        tx,
        {
          companyId,
          actorId: userId,
          action: "role.delete",
          targetType: "role",
          targetId: id,
          before: { name, permissions },
        },
        meta,
      );
    });
  } catch (error) {
    // Someone got this role between the check and the delete.
    throw isForeignKeyViolation(error) ? inUse() : error;
  }
}

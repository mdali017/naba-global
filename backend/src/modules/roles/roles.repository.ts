import type { Prisma } from "../../generated/prisma/client.js";
import { type Db, prisma } from "../../lib/prisma.js";
import type { RoleInput } from "./roles.schema.js";

const roleFields = {
  id: true,
  name: true,
  systemKey: true,
  permissions: true,
  assignedOnly: true,
  _count: { select: { memberships: true } },
} satisfies Prisma.RoleSelect;

type RoleRow = Prisma.RoleGetPayload<{ select: typeof roleFields }>;

const toRole = ({ _count, ...role }: RoleRow) => ({ ...role, userCount: _count.memberships });

export async function findRoles(companyId: string) {
  const rows = await prisma.role.findMany({
    where: { companyId },
    select: roleFields,
    orderBy: { name: "asc" },
  });
  return rows.map(toRole);
}

export async function findRole(db: Db, companyId: string, id: string) {
  const row = await db.role.findFirst({ where: { companyId, id }, select: roleFields });
  return row && toRole(row);
}

/** Makes a second change of the same role wait, so the audit log shows what really changed. */
export async function lockRole(db: Db, companyId: string, id: string) {
  await db.$queryRaw`
    SELECT id FROM erp.roles
    WHERE company_id = ${companyId}::uuid AND id = ${id}::uuid FOR NO KEY UPDATE`;
}

export function createRole(db: Db, companyId: string, data: RoleInput) {
  return db.role.create({ data: { ...data, companyId }, select: { id: true } });
}

export async function updateRole(db: Db, companyId: string, id: string, data: RoleInput) {
  await db.role.update({ where: { companyId_id: { companyId, id } }, data });
}

export async function deleteRole(db: Db, companyId: string, id: string) {
  await db.role.delete({ where: { companyId_id: { companyId, id } } });
}

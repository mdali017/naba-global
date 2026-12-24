import type { Prisma } from "../../generated/prisma/client.js";
import { toSkipTake } from "../../lib/pagination.js";
import { type Db, prisma } from "../../lib/prisma.js";
import type { ListUsersQuery, UserInput, UserStatus } from "./users.schema.js";

const memberFields = {
  isActive: true,
  createdAt: true,
  role: { select: { id: true, name: true, systemKey: true, permissions: true } },
  user: {
    select: {
      id: true,
      name: true,
      email: true,
      isActive: true,
      passwordHash: true,
      _count: { select: { memberships: true } },
    },
  },
} satisfies Prisma.MembershipSelect;

type MemberRow = Prisma.MembershipGetPayload<{ select: typeof memberFields }>;

/** The password hash stays in here: callers only learn whether there is one. */
function toMember({ user, role, isActive, createdAt }: MemberRow) {
  const active = isActive && user.isActive;
  const status: UserStatus = !active ? "inactive" : user.passwordHash ? "active" : "invited";
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    status,
    role,
    createdAt,
    inOtherCompanies: user._count.memberships > 1,
  };
}

const statusFilters: Record<UserStatus, Prisma.MembershipWhereInput> = {
  active: { isActive: true, user: { isActive: true, passwordHash: { not: null } } },
  invited: { isActive: true, user: { isActive: true, passwordHash: null } },
  inactive: { OR: [{ isActive: false }, { user: { isActive: false } }] },
};

export async function findMembers(companyId: string, query: ListUsersQuery) {
  const { search, status, roleId, sort, order } = query;
  const contains = { contains: search, mode: "insensitive" } as const;
  const where: Prisma.MembershipWhereInput = {
    companyId,
    roleId,
    AND: [
      status ? statusFilters[status] : {},
      search ? { user: { OR: [{ name: contains }, { email: contains }] } } : {},
    ],
  };
  const orderBy: Prisma.MembershipOrderByWithRelationInput = {
    name: { user: { name: order } },
    role: { role: { name: order } },
    createdAt: { createdAt: order },
  }[sort];

  const [rows, total] = await Promise.all([
    prisma.membership.findMany({
      where,
      select: memberFields,
      // The id settles ties, so no row shows up on two pages.
      orderBy: [orderBy, { id: "asc" }],
      ...toSkipTake(query),
    }),
    prisma.membership.count({ where }),
  ]);
  return { members: rows.map(toMember), total };
}

export async function findMember(db: Db, companyId: string, userId: string) {
  const row = await db.membership.findUnique({
    where: { companyId_userId: { companyId, userId } },
    select: memberFields,
  });
  return row && toMember(row);
}

/** Changes to a company's users wait for each other, so two admins cannot remove one another. */
export async function lockMembers(db: Db, companyId: string) {
  await db.$queryRaw`SELECT id FROM erp.companies WHERE id = ${companyId}::uuid FOR NO KEY UPDATE`;
}

export function createMember(db: Db, companyId: string, { name, email, roleId }: UserInput) {
  return db.user.create({
    data: { name, email, memberships: { create: { companyId, roleId } } },
    select: { id: true },
  });
}

export async function updateMember(
  db: Db,
  companyId: string,
  userId: string,
  { name, email, roleId }: UserInput,
) {
  await db.user.update({ where: { id: userId }, data: { name, email } });
  await db.membership.update({
    where: { companyId_userId: { companyId, userId } },
    data: { roleId },
  });
}

/** Switching access off also ends the sessions and the unused link, at once. */
export async function setMemberActive(db: Db, companyId: string, userId: string, isActive: boolean) {
  await db.membership.update({
    where: { companyId_userId: { companyId, userId } },
    data: { isActive },
  });
  if (isActive) return;
  await db.session.deleteMany({ where: { companyId, userId } });
  await db.passwordLink.deleteMany({ where: { companyId, userId } });
}

/** Admins who can really sign in. */
export function countWorkingAdmins(db: Db, companyId: string) {
  return db.membership.count({
    where: { companyId, role: { systemKey: "admin" }, ...statusFilters.active },
  });
}

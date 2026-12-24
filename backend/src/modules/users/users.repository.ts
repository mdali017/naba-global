import type { Prisma } from "../../generated/prisma/client.js";
import { toSkipTake } from "../../lib/pagination.js";
import { type Db, prisma } from "../../lib/prisma.js";
import type { ListUsersQuery, UserInput, UserStatus } from "./users.schema.js";

const memberFields = {
  isActive: true,
  createdAt: true,
  role: {
    select: { id: true, name: true, systemKey: true, permissions: true, assignedOnly: true },
  },
  territories: { select: { territory: { select: { id: true, name: true } } } },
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
function toMember({ user, role, isActive, createdAt, territories }: MemberRow) {
  const active = isActive && user.isActive;
  const status: UserStatus = !active ? "inactive" : user.passwordHash ? "active" : "invited";
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    status,
    role,
    territories: territories.map((row) => row.territory),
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

export async function createMember(db: Db, companyId: string, input: UserInput) {
  const { name, email, roleId, territoryIds } = input;
  const { id } = await db.user.create({
    data: { name, email, memberships: { create: { companyId, roleId } } },
    select: { id: true },
  });
  await saveTerritories(db, companyId, id, territoryIds);
  return { id };
}

async function saveTerritories(db: Db, companyId: string, userId: string, ids: string[]) {
  await db.membershipTerritory.createMany({
    data: ids.map((territoryId) => ({ companyId, userId, territoryId })),
  });
}

export async function updateMember(
  db: Db,
  companyId: string,
  userId: string,
  { name, email, roleId, territoryIds }: UserInput,
) {
  await db.user.update({ where: { id: userId }, data: { name, email } });
  await db.membership.update({
    where: { companyId_userId: { companyId, userId } },
    data: { roleId },
  });
  await db.membershipTerritory.deleteMany({ where: { companyId, userId } });
  await saveTerritories(db, companyId, userId, territoryIds);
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

/** Active users, invited ones included, and how many the company or its plan allows. */
export async function countUsers(db: Db, companyId: string) {
  const { userLimit, plan } = await db.company.findUniqueOrThrow({
    where: { id: companyId },
    select: { userLimit: true, plan: { select: { userLimit: true } } },
  });
  const users = await db.membership.count({ where: { companyId, isActive: true } });
  return { users, limit: userLimit ?? plan?.userLimit ?? null };
}

/** Admins who can really sign in. */
export function countWorkingAdmins(db: Db, companyId: string) {
  return db.membership.count({
    where: { companyId, role: { systemKey: "admin" }, ...statusFilters.active },
  });
}

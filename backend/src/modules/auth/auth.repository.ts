import type { Permission } from "../../config/permissions.js";
import { type Db, prisma } from "../../lib/prisma.js";

export type AuthContext = {
  sessionId: string;
  lastSeenAt: Date;
  userId: string;
  userName: string;
  email: string;
  companyId: string;
  companyName: string;
  roleName: string;
  roleKey: string | null;
  permissions: Permission[];
};

export function findUserByEmail(email: string) {
  return prisma.user.findUnique({
    where: { email },
    include: {
      memberships: {
        where: { isActive: true, company: { status: "ACTIVE" } },
        orderBy: { createdAt: "asc" },
        take: 1,
      },
    },
  });
}

type NewSession = {
  tokenHash: string;
  companyId: string;
  userId: string;
  expiresAt: Date;
  ip?: string;
  userAgent?: string;
};

export function createSession(db: Db, data: NewSession) {
  return db.session.create({ data });
}

export async function deleteExpiredSessions(db: Db, userId: string, idleSince: Date) {
  await db.session.deleteMany({
    where: {
      userId,
      OR: [{ expiresAt: { lt: new Date() } }, { lastSeenAt: { lt: idleSince } }],
    },
  });
}

/** One joined query, because it runs on every request. Only fully active access is returned. */
export async function findAuthContext(tokenHash: string, idleSince: Date) {
  const rows = await prisma.$queryRaw<AuthContext[]>`
    SELECT s.id::text AS "sessionId", s.last_seen_at AS "lastSeenAt",
           u.id::text AS "userId", u.name AS "userName", u.email,
           c.id::text AS "companyId", c.name AS "companyName",
           r.name AS "roleName", r.system_key AS "roleKey", r.permissions
    FROM erp.sessions s
    JOIN erp.users u ON u.id = s.user_id AND u.is_active
    JOIN erp.memberships m
      ON m.company_id = s.company_id AND m.user_id = s.user_id AND m.is_active
    JOIN erp.roles r ON r.company_id = m.company_id AND r.id = m.role_id
    JOIN erp.companies c ON c.id = s.company_id AND c.status::text = 'ACTIVE'
    WHERE s.token_hash = ${tokenHash}
      AND s.expires_at > now()
      AND s.last_seen_at > ${idleSince}`;
  return rows[0];
}

export async function touchSession(id: string) {
  await prisma.session.updateMany({ where: { id }, data: { lastSeenAt: new Date() } });
}

export async function deleteSession(db: Db, id: string) {
  await db.session.deleteMany({ where: { id } });
}

export async function findPasswordHash(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { passwordHash: true },
  });
  return user?.passwordHash ?? undefined;
}

/** Saves the new password and ends every session of the user, except the one given. */
export async function savePassword(
  db: Db,
  userId: string,
  passwordHash: string,
  keepSessionId?: string,
) {
  await db.user.update({ where: { id: userId }, data: { passwordHash } });
  await db.session.deleteMany({ where: { userId, id: { not: keepSessionId } } });
}

type NewPasswordLink = { companyId: string; userId: string; tokenHash: string; expiresAt: Date };

export async function replacePasswordLink(db: Db, link: NewPasswordLink) {
  const { companyId, userId, tokenHash, expiresAt } = link;
  await db.passwordLink.upsert({
    where: { companyId_userId: { companyId, userId } },
    create: link,
    update: { tokenHash, expiresAt, createdAt: new Date() },
  });
}

/** Only a link that has not expired and whose user still has access. */
export async function findPasswordLink(tokenHash: string) {
  const link = await prisma.passwordLink.findFirst({
    where: {
      tokenHash,
      expiresAt: { gt: new Date() },
      membership: { isActive: true, user: { isActive: true }, company: { status: "ACTIVE" } },
    },
    select: {
      companyId: true,
      userId: true,
      membership: { select: { user: { select: { name: true, email: true } } } },
    },
  });
  return link && { companyId: link.companyId, userId: link.userId, ...link.membership.user };
}

/** Removes the link. False when another request used or replaced it first. */
export async function usePasswordLink(db: Db, tokenHash: string) {
  const { count } = await db.passwordLink.deleteMany({
    where: { tokenHash, expiresAt: { gt: new Date() } },
  });
  return count === 1;
}

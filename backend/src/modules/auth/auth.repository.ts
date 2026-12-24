import type { Permission } from "../../config/permissions.js";
import { type Db, prisma } from "../../lib/prisma.js";

/** Who asks, whatever kind of account it is. */
export type Actor = { sessionId: string; userId: string; companyId?: string };

/** What the subscription allows. "grace" still allows everything, "readOnly" only looking. */
export type Access = "full" | "grace" | "readOnly";

export type AuthContext = {
  sessionId: string;
  lastSeenAt: Date;
  userId: string;
  userName: string;
  email: string;
  companyId: string;
  companyName: string;
  /** Changes with every new logo, so browsers can keep the picture. */
  logoId: string | null;
  roleName: string;
  roleKey: string | null;
  permissions: Permission[];
  /** Sees only the dealers assigned to them or in their territories. */
  assignedOnly: boolean;
  access: Access;
  paidUntil: string | null;
  /** A platform admin who looks at the records with the company's permission. */
  isSupport: boolean;
};

export type PlatformContext = {
  sessionId: string;
  lastSeenAt: Date;
  userId: string;
  userName: string;
  email: string;
};

type SessionRow = Omit<AuthContext, "access" | "permissions"> & {
  permissions: Permission[] | null;
  modulesOff: string[];
  graceDays: number;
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
  /** Left out for platform admins. */
  companyId?: string;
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
  const rows = await prisma.$queryRaw<SessionRow[]>`
    SELECT s.id::text AS "sessionId", s.last_seen_at AS "lastSeenAt",
           u.id::text AS "userId", u.name AS "userName", u.email,
           c.id::text AS "companyId", c.name AS "companyName", p.logo_id::text AS "logoId",
           coalesce(r.name, 'Support') AS "roleName", r.system_key AS "roleKey", r.permissions,
           coalesce(r.assigned_only, false) AS "assignedOnly",
           g.id IS NOT NULL AS "isSupport",
           c.paid_until::text AS "paidUntil", c.grace_days AS "graceDays",
           coalesce(p.hidden_modules, '{}') || coalesce(l.disabled_modules, '{}') AS "modulesOff"
    FROM erp.sessions s
    JOIN erp.users u ON u.id = s.user_id AND u.is_active
    LEFT JOIN erp.support_grants g
      ON g.id = s.support_grant_id AND g.revoked_at IS NULL AND g.expires_at > now()
        AND u.is_platform_admin
    JOIN erp.companies c
      ON c.id = coalesce(s.company_id, g.company_id) AND c.status::text = 'ACTIVE'
    LEFT JOIN erp.memberships m
      ON m.company_id = s.company_id AND m.user_id = s.user_id AND m.is_active
    LEFT JOIN erp.roles r ON r.company_id = m.company_id AND r.id = m.role_id
    LEFT JOIN erp.company_profiles p ON p.company_id = c.id
    LEFT JOIN erp.plans l ON l.id = c.plan_id
    WHERE (m.id IS NOT NULL OR g.id IS NOT NULL) AND s.token_hash = ${tokenHash}
      AND s.expires_at > now()
      AND s.last_seen_at > ${idleSince}`;
  return rows[0];
}

export async function findPlatformContext(tokenHash: string, idleSince: Date) {
  const session = await prisma.session.findFirst({
    where: {
      tokenHash,
      companyId: null,
      expiresAt: { gt: new Date() },
      lastSeenAt: { gt: idleSince },
      user: { isActive: true, isPlatformAdmin: true },
    },
    select: { id: true, lastSeenAt: true, user: { select: { id: true, name: true, email: true } } },
  });
  if (!session) return undefined;
  const { id, lastSeenAt, user } = session;
  return {
    sessionId: id,
    lastSeenAt,
    userId: user.id,
    userName: user.name,
    email: user.email,
  } satisfies PlatformContext;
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

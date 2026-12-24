import { allPermissions } from "../../config/permissions.js";
import { addDays, today } from "../../lib/dates.js";
import { AppError } from "../../lib/errors.js";
import { verifyPassword } from "../../lib/password.js";
import { prisma } from "../../lib/prisma.js";
import { createToken, hashToken } from "../../lib/token.js";
import { type RequestMeta, writeAudit } from "../../services/audit.service.js";
import * as repository from "./auth.repository.js";
import type { Access, Actor, AuthContext } from "./auth.repository.js";
import type { LoginInput } from "./auth.schema.js";

const minute = 60_000;
const idleLimit = 12 * 60 * minute;
const touchInterval = 5 * minute;
export const sessionLifetime = 7 * 24 * 60 * minute;

const idleSince = () => new Date(Date.now() - idleLimit);

/** Returns the secret for the session cookie. Only its hash is stored. */
export async function login({ email, password }: LoginInput, meta: RequestMeta) {
  const user = await repository.findUserByEmail(email);
  const passwordMatches = await verifyPassword(password, user?.passwordHash ?? undefined);
  const membership = user?.memberships[0];

  if (!user || !passwordMatches) {
    if (user) {
      await writeAudit(
        prisma,
        {
          companyId: membership?.companyId,
          action: "auth.login_failed",
          targetType: "user",
          targetId: user.id,
        },
        meta,
      );
    }
    throw new AppError(401, "INVALID_CREDENTIALS", "Email or password is wrong");
  }
  if (!user.isActive || (!membership && !user.isPlatformAdmin)) {
    throw new AppError(403, "ACCOUNT_DISABLED", "This account has no active access");
  }

  const token = createToken();
  const companyId = user.isPlatformAdmin ? undefined : membership?.companyId;

  await prisma.$transaction(async (tx) => {
    await repository.deleteExpiredSessions(tx, user.id, idleSince());
    await repository.createSession(tx, {
      tokenHash: hashToken(token),
      companyId,
      userId: user.id,
      expiresAt: new Date(Date.now() + sessionLifetime),
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
    await writeAudit(
      tx,
      {
        companyId,
        actorId: user.id,
        action: "auth.login",
        targetType: "user",
        targetId: user.id,
      },
      meta,
    );
  });

  return token;
}

export function accessOn(day: string, paidUntil: string | null, graceDays: number): Access {
  if (!paidUntil || day <= paidUntil) return "full";
  return day <= addDays(paidUntil, graceDays) ? "grace" : "readOnly";
}

const viewPermissions = allPermissions.filter((permission) => permission.endsWith(".view"));

/** A session inside a company: a member, or a platform admin with the company's permission. */
export async function resolveSession(token: string): Promise<AuthContext | undefined> {
  const row = await repository.findAuthContext(hashToken(token), idleSince());
  if (!row) return undefined;
  await touch(row);

  const { permissions, modulesOff, graceDays, ...context } = row;
  const isOn = (permission: string) => !modulesOff.includes(permission.split(".")[0]!);
  return {
    ...context,
    permissions: (context.isSupport ? viewPermissions : (permissions ?? [])).filter(isOn),
    access: accessOn(today(), context.paidUntil, graceDays),
  };
}

export async function resolvePlatformSession(token: string) {
  const context = await repository.findPlatformContext(hashToken(token), idleSince());
  if (context) await touch(context);
  return context;
}

async function touch({ sessionId, lastSeenAt }: { sessionId: string; lastSeenAt: Date }) {
  if (Date.now() - lastSeenAt.getTime() > touchInterval) await repository.touchSession(sessionId);
}

export async function logout(actor: Actor, meta: RequestMeta) {
  await prisma.$transaction(async (tx) => {
    await repository.deleteSession(tx, actor.sessionId);
    await writeAudit(
      tx,
      {
        companyId: actor.companyId,
        actorId: actor.userId,
        action: "auth.logout",
        targetType: "user",
        targetId: actor.userId,
      },
      meta,
    );
  });
}

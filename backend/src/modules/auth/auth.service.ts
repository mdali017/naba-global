import { createHash, randomBytes } from "node:crypto";
import { AppError } from "../../lib/errors.js";
import { verifyPassword } from "../../lib/password.js";
import { prisma } from "../../lib/prisma.js";
import { type RequestMeta, writeAudit } from "../../services/audit.service.js";
import * as repository from "./auth.repository.js";
import type { AuthContext } from "./auth.repository.js";
import type { LoginInput } from "./auth.schema.js";

const minute = 60_000;
const idleLimit = 12 * 60 * minute;
const touchInterval = 5 * minute;
export const sessionLifetime = 7 * 24 * 60 * minute;

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const idleSince = () => new Date(Date.now() - idleLimit);

/** Returns the secret for the session cookie. Only its hash is stored. */
export async function login({ email, password }: LoginInput, meta: RequestMeta) {
  const user = await repository.findUserByEmail(email);
  const passwordMatches = await verifyPassword(password, user?.passwordHash);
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
  if (!user.isActive || !membership) {
    throw new AppError(403, "ACCOUNT_DISABLED", "This account has no active access");
  }

  const token = randomBytes(32).toString("base64url");
  const { companyId } = membership;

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

export async function resolveSession(token: string) {
  const context = await repository.findAuthContext(hashToken(token), idleSince());
  if (context && Date.now() - context.lastSeenAt.getTime() > touchInterval) {
    await repository.touchSession(context.sessionId);
  }
  return context;
}

export async function logout(auth: AuthContext, meta: RequestMeta) {
  await prisma.$transaction(async (tx) => {
    await repository.deleteSession(tx, auth.sessionId);
    await writeAudit(
      tx,
      {
        companyId: auth.companyId,
        actorId: auth.userId,
        action: "auth.logout",
        targetType: "user",
        targetId: auth.userId,
      },
      meta,
    );
  });
}

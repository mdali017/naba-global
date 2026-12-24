import { AppError } from "../../lib/errors.js";
import { hashPassword, verifyPassword } from "../../lib/password.js";
import { type Db, prisma } from "../../lib/prisma.js";
import { createToken, hashToken } from "../../lib/token.js";
import { type RequestMeta, writeAudit } from "../../services/audit.service.js";
import * as repository from "./auth.repository.js";
import type { AuthContext } from "./auth.repository.js";
import type { ChangePasswordInput, SetPasswordInput } from "./auth.schema.js";

const linkLifetime = 48 * 60 * 60_000;

const linkInvalid = () =>
  new AppError(410, "LINK_INVALID", "This link has expired or was already used");

/** Returns the secret for the link. It cannot be read again later: only its hash is stored. */
export async function createPasswordLink(db: Db, member: { companyId: string; userId: string }) {
  const token = createToken();
  const expiresAt = new Date(Date.now() + linkLifetime);
  await repository.replacePasswordLink(db, { ...member, tokenHash: hashToken(token), expiresAt });
  return { token, expiresAt };
}

export async function findLinkOwner(token: string) {
  const link = await repository.findPasswordLink(hashToken(token));
  if (!link) throw linkInvalid();
  return { name: link.name, email: link.email };
}

export async function setPasswordWithLink({ token, password }: SetPasswordInput, meta: RequestMeta) {
  const tokenHash = hashToken(token);
  const link = await repository.findPasswordLink(tokenHash);
  if (!link) throw linkInvalid();
  const { companyId, userId } = link;
  const passwordHash = await hashPassword(password);

  await prisma.$transaction(async (tx) => {
    if (!(await repository.usePasswordLink(tx, tokenHash))) throw linkInvalid();
    await repository.savePassword(tx, userId, passwordHash);
    await writeAudit(
      tx,
      {
        companyId,
        actorId: userId,
        action: "auth.password_set",
        targetType: "user",
        targetId: userId,
      },
      meta,
    );
  });
}

/** Signs the user out everywhere else. */
export async function changeOwnPassword(
  auth: AuthContext,
  { currentPassword, newPassword }: ChangePasswordInput,
  meta: RequestMeta,
) {
  const { userId, companyId, sessionId } = auth;
  if (!(await verifyPassword(currentPassword, await repository.findPasswordHash(userId)))) {
    throw new AppError(422, "WRONG_PASSWORD", "The current password is wrong");
  }
  const passwordHash = await hashPassword(newPassword);

  await prisma.$transaction(async (tx) => {
    await repository.savePassword(tx, userId, passwordHash, sessionId);
    await writeAudit(
      tx,
      {
        companyId,
        actorId: userId,
        action: "auth.password_change",
        targetType: "user",
        targetId: userId,
      },
      meta,
    );
  });
}

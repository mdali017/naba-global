import { AppError } from "../../lib/errors.js";
import { pageMeta } from "../../lib/pagination.js";
import { type Db, isUniqueViolation, prisma } from "../../lib/prisma.js";
import { type RequestMeta, writeAudit } from "../../services/audit.service.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { createPasswordLink } from "../auth/password.service.js";
import { assertHoldsAll, getRole } from "../roles/roles.service.js";
import * as repository from "./users.repository.js";
import type { ListUsersQuery, UserInput } from "./users.schema.js";

const emailTaken = () => new AppError(409, "EMAIL_TAKEN", "This email already has an account");
const ownAccount = () => new AppError(409, "OWN_ACCOUNT", "Not possible on your own account");

export async function listUsers(auth: AuthContext, query: ListUsersQuery) {
  const { members, total } = await repository.findMembers(auth.companyId, query);
  const data = members.map(({ id, name, email, status, createdAt, role }) => ({
    id,
    name,
    email,
    status,
    createdAt,
    role: { id: role.id, name: role.name, systemKey: role.systemKey },
  }));
  return { data, meta: pageMeta(query, total) };
}

/** A user of this company whose access does not go beyond that of the person asking. */
async function getManageable(db: Db, auth: AuthContext, userId: string) {
  const member = await repository.findMember(db, auth.companyId, userId);
  if (!member) throw new AppError(404, "NOT_FOUND", "User not found");
  assertHoldsAll(auth, member.role.permissions);
  return member;
}

/** Name, email and password belong to the person, who may also work in another company. */
function assertOnlyHere(member: { inOtherCompanies: boolean }) {
  if (member.inOtherCompanies) {
    throw new AppError(403, "FORBIDDEN", "This user also belongs to another company");
  }
}

async function getGrantableRole(db: Db, auth: AuthContext, roleId: string) {
  const role = await getRole(db, auth.companyId, roleId);
  assertHoldsAll(auth, role.permissions);
  return role;
}

async function assertAdminRemains(db: Db, companyId: string) {
  if ((await repository.countWorkingAdmins(db, companyId)) > 0) return;
  throw new AppError(409, "LAST_ADMIN", "The company needs at least one active admin");
}

export async function createUser(auth: AuthContext, input: UserInput, meta: RequestMeta) {
  const { companyId } = auth;

  try {
    return await prisma.$transaction(async (tx) => {
      const role = await getGrantableRole(tx, auth, input.roleId);
      const { id } = await repository.createMember(tx, companyId, input);
      const passwordLink = await createPasswordLink(tx, { companyId, userId: id });
      await writeAudit(
        tx,
        {
          companyId,
          actorId: auth.userId,
          action: "user.create",
          targetType: "user",
          targetId: id,
          after: { name: input.name, email: input.email, role: role.name },
        },
        meta,
      );
      return { id, passwordLink };
    });
  } catch (error) {
    throw isUniqueViolation(error) ? emailTaken() : error;
  }
}

export async function updateUser(
  auth: AuthContext,
  userId: string,
  input: UserInput,
  meta: RequestMeta,
) {
  const { companyId } = auth;

  try {
    await prisma.$transaction(async (tx) => {
      await repository.lockMembers(tx, companyId);
      const member = await getManageable(tx, auth, userId);
      if (input.name !== member.name || input.email !== member.email) assertOnlyHere(member);

      const roleChanges = input.roleId !== member.role.id;
      if (roleChanges && userId === auth.userId) throw ownAccount();
      const role = roleChanges ? await getGrantableRole(tx, auth, input.roleId) : member.role;

      await repository.updateMember(tx, companyId, userId, input);
      if (roleChanges && member.role.systemKey === "admin") await assertAdminRemains(tx, companyId);
      await writeAudit(
        tx,
        {
          companyId,
          actorId: auth.userId,
          action: "user.update",
          targetType: "user",
          targetId: userId,
          before: { name: member.name, email: member.email, role: member.role.name },
          after: { name: input.name, email: input.email, role: role.name },
        },
        meta,
      );
    });
  } catch (error) {
    throw isUniqueViolation(error) ? emailTaken() : error;
  }
}

export async function setUserActive(
  auth: AuthContext,
  userId: string,
  active: boolean,
  meta: RequestMeta,
) {
  const { companyId } = auth;
  if (userId === auth.userId) throw ownAccount();

  await prisma.$transaction(async (tx) => {
    await repository.lockMembers(tx, companyId);
    const member = await getManageable(tx, auth, userId);
    if ((member.status !== "inactive") === active) return;

    await repository.setMemberActive(tx, companyId, userId, active);
    if (!active && member.role.systemKey === "admin") await assertAdminRemains(tx, companyId);
    await writeAudit(
      tx,
      {
        companyId,
        actorId: auth.userId,
        action: active ? "user.activate" : "user.deactivate",
        targetType: "user",
        targetId: userId,
      },
      meta,
    );
  });
}

/** For a forgotten password or an expired invitation. The old password works until the link is used. */
export async function resetPassword(auth: AuthContext, userId: string, meta: RequestMeta) {
  const { companyId } = auth;
  // Changing your own password needs the current one.
  if (userId === auth.userId) throw ownAccount();

  return prisma.$transaction(async (tx) => {
    const member = await getManageable(tx, auth, userId);
    assertOnlyHere(member);
    if (member.status === "inactive") {
      throw new AppError(409, "CONFLICT", "Activate this user first");
    }
    const passwordLink = await createPasswordLink(tx, { companyId, userId });
    await writeAudit(
      tx,
      {
        companyId,
        actorId: auth.userId,
        action: "user.password_link",
        targetType: "user",
        targetId: userId,
      },
      meta,
    );
    return passwordLink;
  });
}

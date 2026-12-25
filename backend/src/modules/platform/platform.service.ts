import type { Prisma } from "../../generated/prisma/client.js";
import { fromDate, today, toDate } from "../../lib/dates.js";
import { AppError } from "../../lib/errors.js";
import { pageMeta, toSkipTake } from "../../lib/pagination.js";
import { type Db, isForeignKeyViolation, isUniqueViolation, prisma } from "../../lib/prisma.js";
import { type RequestMeta, writeAudit } from "../../services/audit.service.js";
import type { PlatformContext } from "../auth/auth.repository.js";
import { accessOn } from "../auth/auth.service.js";
import { createPasswordLink } from "../auth/password.service.js";
import * as companies from "../companies/companies.service.js";
import type {
  CompanyInput,
  InviteInput,
  ListActivityQuery,
  ListCompaniesQuery,
  NewCompanyInput,
  PlanInput,
} from "./platform.schema.js";

const notFound = () => new AppError(404, "NOT_FOUND", "Not found");

/** Only what is needed to run the platform. Business records are never read here. */
const companyFields = {
  id: true,
  name: true,
  status: true,
  plan: { select: { id: true, name: true, userLimit: true } },
  userLimit: true,
  paidUntil: true,
  graceDays: true,
  createdAt: true,
  _count: { select: { memberships: { where: { isActive: true } } } },
} satisfies Prisma.CompanySelect;

type Row = Prisma.CompanyGetPayload<{ select: typeof companyFields }>;

const present = ({ _count, paidUntil, ...row }: Row) => {
  const until = paidUntil && fromDate(paidUntil);
  return {
    ...row,
    paidUntil: until,
    access: accessOn(today(), until, row.graceDays),
    users: _count.memberships,
  };
};

const activeGrant = () => ({ revokedAt: null, expiresAt: { gt: new Date() } });

export async function listCompanies(query: ListCompaniesQuery) {
  const { search, status } = query;
  const where: Prisma.CompanyWhereInput = {
    status,
    name: search ? { contains: search, mode: "insensitive" } : undefined,
  };
  const [rows, total] = await Promise.all([
    prisma.company.findMany({
      where,
      select: companyFields,
      orderBy: [{ name: "asc" }, { id: "asc" }],
      ...toSkipTake(query),
    }),
    prisma.company.count({ where }),
  ]);
  const copies = await copiesAmong(rows.map((row) => row.id));
  const data = rows.map((row) => ({ ...present(row), copyOf: copies.get(row.id) ?? null }));
  return { data, meta: pageMeta(query, total) };
}

/** Companies that came out of a backup, with the time of that backup and what they are a copy of. */
async function copiesAmong(ids: string[]) {
  const rows = await prisma.restoreRequest.findMany({
    where: { targetCompanyId: { in: ids } },
    select: {
      targetCompanyId: true,
      company: { select: { id: true, name: true, status: true } },
      backup: { select: { startedAt: true } },
    },
  });
  return new Map(
    rows.map(({ targetCompanyId, company, backup }) => [
      targetCompanyId!,
      { ...company, takenAt: backup.startedAt },
    ]),
  );
}

export async function getCompany(id: string) {
  const row = await prisma.company.findUnique({
    where: { id },
    select: {
      ...companyFields,
      memberships: {
        where: { role: { systemKey: "admin" } },
        select: {
          isActive: true,
          user: { select: { name: true, email: true, passwordHash: true } },
        },
        orderBy: { createdAt: "asc" },
      },
      supportGrants: {
        where: activeGrant(),
        select: { reason: true, expiresAt: true },
        orderBy: { expiresAt: "desc" },
        take: 1,
      },
    },
  });
  if (!row) throw notFound();
  const { memberships, supportGrants, ...company } = row;
  return {
    ...present(company),
    copyOf: (await copiesAmong([id])).get(id) ?? null,
    admins: memberships.map(({ isActive, user }) => ({
      name: user.name,
      email: user.email,
      status: !isActive ? "inactive" : user.passwordHash ? "active" : "invited",
    })),
    support: supportGrants[0] ?? null,
  };
}

type Audit = {
  companyId?: string;
  action: string;
  targetType: string;
  targetId: string;
  before?: Prisma.InputJsonValue;
  after?: Prisma.InputJsonValue;
  reason?: string;
};
const record = (db: Db, actor: PlatformContext, meta: RequestMeta, entry: Audit) =>
  writeAudit(db, { ...entry, actorId: actor.userId }, meta);

async function assertPlan(db: Db, id: string | null) {
  if (id && !(await db.plan.findUnique({ where: { id }, select: { id: true } }))) {
    throw new AppError(422, "VALIDATION_FAILED", "Unknown plan");
  }
}

export async function createCompany(
  actor: PlatformContext,
  input: NewCompanyInput,
  meta: RequestMeta,
) {
  const { name, adminName, adminEmail, paidUntil, ...terms } = input;
  await assertPlan(prisma, terms.planId);
  const { company, passwordLink } = await companies.createCompany(
    { companyName: name, adminName, adminEmail },
    { meta, actorId: actor.userId, terms: { ...terms, paidUntil: paidUntil && toDate(paidUntil) } },
  );
  return { id: company.id, passwordLink };
}

const describe = (row: Row) => ({
  name: row.name,
  plan: row.plan?.name ?? null,
  userLimit: row.userLimit,
  paidUntil: row.paidUntil && fromDate(row.paidUntil),
  graceDays: row.graceDays,
});

export async function updateCompany(
  actor: PlatformContext,
  id: string,
  { paidUntil, ...input }: CompanyInput,
  meta: RequestMeta,
) {
  await prisma.$transaction(async (tx) => {
    const before = await tx.company.findUnique({ where: { id }, select: companyFields });
    if (!before) throw notFound();
    await assertPlan(tx, input.planId);
    const after = await tx.company.update({
      where: { id },
      data: { ...input, paidUntil: paidUntil && toDate(paidUntil) },
      select: companyFields,
    });
    await record(tx, actor, meta, {
      companyId: id,
      action: "platform.company",
      targetType: "company",
      targetId: id,
      before: describe(before),
      after: describe(after),
    });
  });
}

/**
 * Someone who signs in ends up in one company. With a restored copy next to its original, both
 * active, nobody would know in which one they work.
 */
async function assertUsersAreFree(db: Db, id: string) {
  const other = await db.company.findFirst({
    where: {
      id: { not: id },
      status: "ACTIVE",
      memberships: {
        some: { isActive: true, user: { memberships: { some: { companyId: id, isActive: true } } } },
      },
    },
    select: { name: true },
  });
  if (other) {
    throw new AppError(409, "USERS_ELSEWHERE", "Its users work in another active company", {
      company: other.name,
    });
  }
}

/** A suspended company keeps all its records, but nobody can sign in. */
export async function setStatus(
  actor: PlatformContext,
  id: string,
  status: "ACTIVE" | "SUSPENDED",
  reason: string,
  meta: RequestMeta,
) {
  await prisma.$transaction(async (tx) => {
    if (status === "ACTIVE") await assertUsersAreFree(tx, id);
    const { count } = await tx.company.updateMany({ where: { id }, data: { status } });
    if (count === 0) throw notFound();
    if (status === "SUSPENDED") await tx.session.deleteMany({ where: { companyId: id } });
    await record(tx, actor, meta, {
      companyId: id,
      action: status === "ACTIVE" ? "platform.activate" : "platform.suspend",
      targetType: "company",
      targetId: id,
      reason,
    });
  });
}

/** Invites another company admin, or gives one who has not signed in yet a new link. */
export async function inviteAdmin(
  actor: PlatformContext,
  companyId: string,
  { name, email }: InviteInput,
  meta: RequestMeta,
) {
  try {
    return await prisma.$transaction(async (tx) => {
      const role = await tx.role.findFirst({
        where: { companyId, systemKey: "admin" },
        select: { id: true },
      });
      if (!role) throw notFound();
      const waiting = await tx.membership.findFirst({
        where: { companyId, roleId: role.id, isActive: true, user: { email, passwordHash: null } },
        select: { userId: true },
      });
      const userId =
        waiting?.userId ??
        (
          await tx.user.create({
            data: { name, email, memberships: { create: { companyId, roleId: role.id } } },
            select: { id: true },
          })
        ).id;
      const passwordLink = await createPasswordLink(tx, { companyId, userId });
      await record(tx, actor, meta, {
        companyId,
        action: "platform.invite",
        targetType: "user",
        targetId: userId,
        after: { name, email },
      });
      return passwordLink;
    });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    throw new AppError(409, "EMAIL_TAKEN", "This email already has an account");
  }
}

export async function listPlans() {
  const rows = await prisma.plan.findMany({
    select: {
      id: true,
      name: true,
      userLimit: true,
      disabledModules: true,
      _count: { select: { companies: true } },
    },
    orderBy: { name: "asc" },
  });
  return rows.map(({ _count, ...plan }) => ({ ...plan, companies: _count.companies }));
}

export async function savePlan(
  actor: PlatformContext,
  id: string | null,
  input: PlanInput,
  meta: RequestMeta,
) {
  try {
    await prisma.$transaction(async (tx) => {
      const before = id && (await tx.plan.findUnique({ where: { id } }));
      if (id && !before) throw notFound();
      const plan = id
        ? await tx.plan.update({ where: { id }, data: input })
        : await tx.plan.create({ data: input });
      await record(tx, actor, meta, {
        action: "platform.plan",
        targetType: "plan",
        targetId: plan.id,
        before: before
          ? {
              name: before.name,
              userLimit: before.userLimit,
              disabledModules: before.disabledModules,
            }
          : undefined,
        after: input,
      });
    });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    throw new AppError(409, "NAME_TAKEN", "Another plan has this name");
  }
}

export async function deletePlan(actor: PlatformContext, id: string, meta: RequestMeta) {
  try {
    await prisma.$transaction(async (tx) => {
      const plan = await tx.plan.findUnique({ where: { id } });
      if (!plan) throw notFound();
      await tx.plan.delete({ where: { id } });
      await record(tx, actor, meta, {
        action: "platform.plan_delete",
        targetType: "plan",
        targetId: id,
        before: { name: plan.name },
      });
    });
  } catch (error) {
    throw isForeignKeyViolation(error)
      ? new AppError(409, "IN_USE", "Companies still have this plan")
      : error;
  }
}

/** Looks at a company, for as long as its own admin allows. The company sees this in its log. */
export async function openSupport(actor: PlatformContext, companyId: string, meta: RequestMeta) {
  await prisma.$transaction(async (tx) => {
    const grant = await tx.supportGrant.findFirst({
      where: { companyId, ...activeGrant() },
      select: { id: true, reason: true },
      orderBy: { expiresAt: "desc" },
    });
    if (!grant) throw new AppError(403, "FORBIDDEN", "The company has not given permission");
    await tx.session.update({
      where: { id: actor.sessionId },
      data: { supportGrantId: grant.id },
    });
    await record(tx, actor, meta, {
      companyId,
      action: "support.open",
      targetType: "support",
      targetId: grant.id,
      reason: grant.reason,
    });
  });
}

export async function closeSupport(actor: PlatformContext, meta: RequestMeta) {
  await prisma.$transaction(async (tx) => {
    const session = await tx.session.findUnique({
      where: { id: actor.sessionId },
      select: { supportGrant: { select: { id: true, companyId: true } } },
    });
    if (!session?.supportGrant) return;
    await tx.session.update({ where: { id: actor.sessionId }, data: { supportGrantId: null } });
    await record(tx, actor, meta, {
      companyId: session.supportGrant.companyId,
      action: "support.close",
      targetType: "support",
      targetId: session.supportGrant.id,
    });
  });
}

/** What the people who run the platform did, in all companies. */
export async function listActivity(query: ListActivityQuery) {
  const where = { actor: { isPlatformAdmin: true } } satisfies Prisma.AuditLogWhereInput;
  const [data, total] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      select: {
        id: true,
        createdAt: true,
        action: true,
        targetType: true,
        targetId: true,
        before: true,
        after: true,
        reason: true,
        ip: true,
        actor: { select: { id: true, name: true } },
        company: { select: { name: true } },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...toSkipTake(query),
    }),
    prisma.auditLog.count({ where }),
  ]);
  return { data, meta: pageMeta(query, total) };
}

export async function getHealth() {
  const started = performance.now();
  await prisma.$queryRaw`SELECT 1`;
  const databaseMs = Math.round(performance.now() - started);
  const twoDays = new Date(Date.now() - 48 * 60 * 60_000);
  const [active, suspended, users, withoutBackup] = await Promise.all([
    prisma.company.count({ where: { status: "ACTIVE" } }),
    prisma.company.count({ where: { status: "SUSPENDED" } }),
    prisma.membership.count({ where: { isActive: true } }),
    // A company of today has its first one tonight.
    prisma.company.count({
      where: {
        status: "ACTIVE",
        createdAt: { lt: twoDays },
        backups: { none: { status: "DONE", startedAt: { gte: twoDays } } },
      },
    }),
  ]);
  const upMinutes = Math.floor(process.uptime() / 60);
  return { databaseMs, upMinutes, active, suspended, users, withoutBackup };
}

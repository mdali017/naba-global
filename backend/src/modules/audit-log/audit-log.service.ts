import type { Prisma } from "../../generated/prisma/client.js";
import { endOfDay, startOfDay } from "../../lib/dates.js";
import { pageMeta, toSkipTake } from "../../lib/pagination.js";
import { prisma } from "../../lib/prisma.js";
import type { ListAuditQuery } from "./audit-log.schema.js";

/** Everyone who ever belonged to the company, for the "person" filter. */
export const listActors = (companyId: string) =>
  prisma.user.findMany({
    where: { memberships: { some: { companyId } } },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });

export async function listAudit(companyId: string, query: ListAuditQuery) {
  const { from, to, actorId, area, targetId, order } = query;
  const where: Prisma.AuditLogWhereInput = {
    companyId,
    actorId,
    targetId,
    action: area && { startsWith: `${area}.` },
    createdAt: { gte: from && startOfDay(from), lt: to && endOfDay(to) },
  };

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
      },
      orderBy: [{ createdAt: order }, { id: order }],
      ...toSkipTake(query),
    }),
    prisma.auditLog.count({ where }),
  ]);
  return { data, meta: pageMeta(query, total) };
}

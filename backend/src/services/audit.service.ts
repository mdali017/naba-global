import type { Request } from "express";
import type { Prisma } from "../generated/prisma/client.js";
import type { Db } from "../lib/prisma.js";

/** Where a request came from, kept on audit records. */
export type RequestMeta = { requestId?: string; ip?: string; userAgent?: string };

export function requestMeta(req: Request): RequestMeta {
  return { requestId: String(req.id), ip: req.ip, userAgent: req.get("user-agent")?.slice(0, 300) };
}

type AuditEntry = {
  companyId?: string;
  actorId?: string;
  action: string;
  targetType: string;
  targetId?: string;
  before?: Prisma.InputJsonValue;
  after?: Prisma.InputJsonValue;
  reason?: string;
};

/** For a change by a signed-in user. Takes the same transaction as the change itself. */
export const auditChange = (
  db: Db,
  auth: { companyId: string; userId: string },
  meta: RequestMeta,
  entry: Omit<AuditEntry, "companyId" | "actorId">,
) => writeAudit(db, { ...entry, companyId: auth.companyId, actorId: auth.userId }, meta);

/** Pass the transaction that makes the change, so neither is saved without the other. */
export async function writeAudit(db: Db, entry: AuditEntry, meta: RequestMeta = {}) {
  await db.auditLog.create({ data: { ...entry, requestId: meta.requestId, ip: meta.ip } });
}

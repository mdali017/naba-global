import type { Prisma } from "../../generated/prisma/client.js";
import { momentText } from "../../lib/dates.js";
import { AppError } from "../../lib/errors.js";
import { logger } from "../../lib/logger.js";
import { pageMeta, toSkipTake } from "../../lib/pagination.js";
import { type Db, prisma } from "../../lib/prisma.js";
import { type RequestMeta, writeAudit } from "../../services/audit.service.js";
import { checksumOf } from "../../services/backup/backup-file.js";
import type { Contents } from "../../services/backup/dump.js";
import { BackupError, problemOf } from "../../services/backup/errors.js";
import { backupKey, backupPath } from "../../services/backup/make.js";
import { restoreBackup } from "../../services/backup/restore.js";
import type { PlatformContext } from "../auth/auth.repository.js";
import { namesOf } from "../backups/backups.service.js";
import { inBackground } from "../backups/run-backups.js";
import type { ListRestoresQuery } from "./platform.schema.js";

/** Requests to restore a backup, of all companies. Says nothing about what is in the backup. */
export async function listRestores(query: ListRestoresQuery) {
  const where = { status: query.status };
  const [rows, total] = await Promise.all([
    prisma.restoreRequest.findMany({
      where,
      select: {
        id: true,
        status: true,
        reason: true,
        createdAt: true,
        decidedAt: true,
        requestedBy: true,
        decidedBy: true,
        targetCompanyId: true,
        result: true,
        company: { select: { id: true, name: true, status: true } },
        backup: { select: { startedAt: true, size: true } },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...toSkipTake(query),
    }),
    prisma.restoreRequest.count({ where }),
  ]);
  const names = await namesOf(rows.flatMap((row) => [row.requestedBy, row.decidedBy]));
  const copies = await prisma.company.findMany({
    where: { id: { in: rows.flatMap((row) => row.targetCompanyId ?? []) } },
    select: { id: true, status: true },
  });
  const data = rows.map(({ requestedBy, decidedBy, targetCompanyId, backup, ...row }) => ({
    ...row,
    by: names.get(requestedBy) ?? null,
    decidedBy: decidedBy && (names.get(decidedBy) ?? null),
    takenAt: backup.startedAt,
    size: Number(backup.size),
    copy: copies.find(({ id }) => id === targetCompanyId) ?? null,
  }));
  return { data, meta: pageMeta(query, total) };
}

/** Everyone else who wants to decide about it waits, and then finds that it is decided. */
async function lockRequest(db: Db, id: string) {
  await db.$queryRaw`SELECT id FROM erp.restore_requests WHERE id = ${id}::uuid FOR UPDATE`;
  const request = await db.restoreRequest.findUnique({
    where: { id },
    select: { companyId: true, status: true, reason: true, backup: true },
  });
  if (!request) throw new AppError(404, "NOT_FOUND", "Request not found");
  if (request.status !== "PENDING") {
    throw new AppError(409, "WRONG_STATUS", "Already decided", { status: request.status });
  }
  return request;
}

type Step = "approve" | "reject" | "done" | "failed";
const record = (
  db: Db,
  step: Step,
  entry: { companyId: string; actorId: string; id: string; reason?: string; after?: Prisma.InputJsonValue },
  meta: RequestMeta,
) => {
  const { id, ...rest } = entry;
  return writeAudit(
    db,
    { ...rest, action: `restore.${step}`, targetType: "restore", targetId: id },
    meta,
  );
};

export async function rejectRestore(
  actor: PlatformContext,
  id: string,
  reason: string,
  meta: RequestMeta,
) {
  await prisma.$transaction(async (tx) => {
    const { companyId } = await lockRequest(tx, id);
    await tx.restoreRequest.update({
      where: { id },
      data: {
        status: "REJECTED",
        decidedBy: actor.userId,
        decidedAt: new Date(),
        result: { reason },
      },
    });
    await record(tx, "reject", { companyId, actorId: actor.userId, id, reason }, meta);
  });
}

type Request = Awaited<ReturnType<typeof lockRequest>>;

/** Makes the copy, and says how it ended. */
async function run(actor: PlatformContext, id: string, request: Request, key: Buffer, meta: RequestMeta) {
  const { companyId, backup } = request;
  const path = backupPath(companyId, backup.id);
  const about = { actorId: actor.userId, id };
  try {
    if ((await checksumOf(path)) !== backup.checksum) {
      throw new BackupError("FILE_CHANGED", "The file is not the one that was written");
    }
    await restoreBackup(path, key, {
      expected: backup.contents as unknown as Contents,
      async onDone(db, { companyId: copyId, contents }) {
        const rows = Object.values(contents.rows).reduce((sum, count) => sum + count, 0);
        await db.restoreRequest.update({
          where: { id },
          data: { status: "DONE", targetCompanyId: copyId, result: { rows } },
        });
        const after = { date: momentText(backup.startedAt), count: rows };
        // Both companies know about it: the one that asked, and the copy that came out of it.
        await record(db, "done", { ...about, companyId, after }, meta);
        await record(db, "done", { ...about, companyId: copyId, after }, meta);
      },
    });
  } catch (error) {
    logger.error({ err: error, companyId, requestId: id }, "Restore failed");
    const problem = problemOf(error);
    await prisma
      .$transaction(async (tx) => {
        await tx.restoreRequest.update({
          where: { id },
          data: { status: "FAILED", result: { error: problem } },
        });
        await record(tx, "failed", { ...about, companyId }, meta);
      })
      .catch((reason: unknown) =>
        logger.error({ err: reason, requestId: id }, "Could not note that a restore failed"),
      );
  }
}

/** Restores the backup into a new, suspended company. It goes on after the answer was sent. */
export async function approveRestore(actor: PlatformContext, id: string, meta: RequestMeta) {
  const key = backupKey();
  if (!key) throw new AppError(409, "BACKUP_NOT_SET_UP", "BACKUP_KEY is missing on this server");
  const request = await prisma.$transaction(async (tx) => {
    const found = await lockRequest(tx, id);
    await tx.restoreRequest.update({
      where: { id },
      data: { status: "RUNNING", decidedBy: actor.userId, decidedAt: new Date() },
    });
    const { companyId, reason } = found;
    await record(tx, "approve", { companyId, actorId: actor.userId, id, reason }, meta);
    return found;
  });
  inBackground(run(actor, id, request, key, meta));
}

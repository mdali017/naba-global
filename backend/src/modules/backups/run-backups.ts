import { rm } from "node:fs/promises";
import { logger } from "../../lib/logger.js";
import { type Db, prisma } from "../../lib/prisma.js";
import { problemOf } from "../../services/backup/errors.js";
import { backupKey, backupPath, makeBackup } from "../../services/backup/make.js";

/** How long the files are kept. */
export const keepDays = 30;
const day = 24 * 60 * 60_000;

const running = new Set<Promise<void>>();

/** Goes on after the answer was sent. The work itself says how it ended, so it never throws. */
export function inBackground(work: Promise<void>) {
  running.add(work);
  void work.finally(() => running.delete(work));
}

/** Waits for all backups and restores that were started here. */
export async function finishBackups() {
  while (running.size > 0) await Promise.all(running);
}

/** Removes files that are too old. One that someone asked to restore stays until that is decided. */
async function removeOld(companyId: string) {
  const startedAt = { lt: new Date(Date.now() - keepDays * day) };
  const old = await prisma.backup.findMany({
    where: {
      companyId,
      status: "DONE",
      removedAt: null,
      startedAt,
      requests: { none: { status: { in: ["PENDING", "RUNNING"] } } },
    },
    select: { id: true },
  });
  for (const { id } of old) {
    await rm(backupPath(companyId, id), { force: true });
    await prisma.backup.updateMany({
      where: { companyId, id },
      data: { removedAt: new Date() },
    });
  }
  await prisma.backup.deleteMany({
    where: { companyId, status: "FAILED", startedAt, requests: { none: {} } },
  });
}

async function run(companyId: string, id: string, key: Buffer) {
  const finish = (data: Parameters<typeof prisma.backup.updateMany>[0]["data"]) =>
    prisma.backup.updateMany({
      where: { companyId, id },
      data: { ...data, finishedAt: new Date() },
    });
  try {
    const { size, checksum, contents } = await makeBackup(companyId, id, key);
    await finish({ status: "DONE", size: BigInt(size), checksum, contents });
    await removeOld(companyId);
  } catch (error) {
    logger.error({ err: error, companyId, backupId: id }, "Backup failed");
    const problem = problemOf(error);
    // While writing, a missing path means that the folder cannot be made.
    const code = problem === "FILE_MISSING" ? "NO_ACCESS" : problem;
    await finish({ status: "FAILED", error: code }).catch((reason: unknown) =>
      logger.error({ err: reason, backupId: id }, "Could not note that a backup failed"),
    );
  }
}

type Start = {
  /** Empty when it is made by itself. */
  createdBy?: string;
  /** Does nothing when there is one since then already, also when another server just made it. */
  unlessSince?: Date;
  /** Saves what belongs to it in the same transaction. */
  onStart?: (db: Db, id: string) => Promise<void>;
};

/**
 * Starts a backup of a company. While one is running, a second one makes no sense, so the caller
 * gets that one. `done` comes to its end when the backup does.
 */
export async function startBackup(companyId: string, key: Buffer, options: Start = {}) {
  const { createdBy, unlessSince, onStart } = options;
  const { id, isNew } = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM erp.companies WHERE id = ${companyId}::uuid FOR NO KEY UPDATE`;
    const other = await tx.backup.findFirst({
      where: {
        companyId,
        OR: [
          { status: "RUNNING" },
          ...(unlessSince ? [{ status: "DONE" as const, startedAt: { gte: unlessSince } }] : []),
        ],
      },
      select: { id: true },
    });
    if (other) return { id: other.id, isNew: false };
    const backup = await tx.backup.create({ data: { companyId, createdBy }, select: { id: true } });
    await onStart?.(tx, backup.id);
    return { id: backup.id, isNew: true };
  });
  const done = isNew ? run(companyId, id, key) : Promise.resolve();
  if (isNew) inBackground(done);
  return { id, done };
}

/** After a start: whatever was going on when the server stopped has not come to its end. */
export async function noteInterrupted() {
  const stopped = await prisma.backup.findMany({
    where: { status: "RUNNING" },
    select: { id: true, companyId: true },
  });
  for (const { id, companyId } of stopped) {
    await rm(`${backupPath(companyId, id)}.part`, { force: true });
  }
  await prisma.backup.updateMany({
    where: { status: "RUNNING" },
    data: { status: "FAILED", error: "INTERRUPTED", finishedAt: new Date() },
  });
  await prisma.restoreRequest.updateMany({
    where: { status: "RUNNING" },
    data: { status: "FAILED", result: { error: "INTERRUPTED" } },
  });
}

/** Backs up every company that has none since the given moment, one after the other. */
export async function runDueBackups(since: Date) {
  const key = backupKey();
  if (!key) return;
  const companies = await prisma.company.findMany({
    where: {
      status: "ACTIVE",
      backups: {
        none: {
          OR: [
            { status: { in: ["RUNNING", "DONE"] }, startedAt: { gte: since } },
            // Tries again after an hour, and not all the time.
            { status: "FAILED", startedAt: { gte: new Date(Date.now() - 60 * 60_000) } },
          ],
        },
      },
    },
    select: { id: true },
    orderBy: { id: "asc" },
  });
  for (const { id } of companies) {
    const { done } = await startBackup(id, key, { unlessSince: since });
    await done;
  }
}

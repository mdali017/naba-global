import { mkdir, rename, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { env } from "../../config/env.js";
import { prisma } from "../../lib/prisma.js";
import { readBackup, writeBackup } from "./backup-file.js";
import { type Contents, dumpCompany } from "./dump.js";
import { BackupError } from "./errors.js";

/** The key of this server. Without one, no backups are made. */
export const backupKey = () => (env.BACKUP_KEY ? Buffer.from(env.BACKUP_KEY, "hex") : undefined);

/** Names are ids that we made ourselves, so a path can never lead anywhere else. */
export const backupPath = (companyId: string, id: string) =>
  resolve(env.BACKUP_DIR, companyId, `${id}.naba`);

/** Reads a new file once more, because a backup that cannot be read is worse than none. */
async function proveReadable(path: string, key: Buffer, { rows }: Contents) {
  let lines = 0;
  let last = "";
  for await (const line of readBackup(path, key)) {
    lines += 1;
    last = line;
  }
  const ended = (JSON.parse(last) as { end?: Record<string, number> }).end ?? {};
  const all = Object.values(rows).reduce((sum, count) => sum + count, 0);
  const isSame = Object.entries(rows).every(([table, count]) => ended[table] === count);
  // More lines than rows: the headings and the users are lines as well.
  if (!isSame || lines <= all) throw new BackupError("NOT_THE_SAME", "The file is not complete");
}

/** Writes everything one company has into a file, and says what is in it. */
export async function makeBackup(companyId: string, id: string, key: Buffer) {
  const path = backupPath(companyId, id);
  // Under another name until it is finished, so half a file never looks like a whole one.
  const part = `${path}.part`;
  const contents: Partial<Contents> = {};
  try {
    await mkdir(dirname(path), { recursive: true });
    const file = await prisma.$transaction(
      (tx) => writeBackup(part, key, dumpCompany(tx, companyId, contents)),
      // Sees everything as it was when it started, while others go on working.
      { isolationLevel: "RepeatableRead", maxWait: 60_000, timeout: 60 * 60_000 },
    );
    await proveReadable(part, key, contents as Contents);
    await rename(part, path);
    return { ...file, contents: contents as Contents };
  } catch (error) {
    await rm(part, { force: true });
    throw error;
  }
}

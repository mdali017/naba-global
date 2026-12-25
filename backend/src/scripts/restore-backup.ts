/**
 * For the person who looks after the server:
 *
 *   npm run backup:test                 tries the newest backup of every company, and leaves nothing
 *   npm run backup:restore -- <file>    makes a company out of a file, also in an empty database
 */
import { resolve } from "node:path";
import { prisma } from "../lib/prisma.js";
import type { Contents } from "../services/backup/dump.js";
import { BackupError, problemOf } from "../services/backup/errors.js";
import { backupKey, backupPath } from "../services/backup/make.js";
import { restoreBackup } from "../services/backup/restore.js";

const print = (text: string) => process.stdout.write(`${text}\n`);
const [argument] = process.argv.slice(2);
const isTrial = argument === "--trial";
const key = backupKey();

const describe = ({ rows, figures }: Contents) => {
  const count = Object.values(rows).reduce((sum, value) => sum + value, 0);
  const amounts = Object.entries(figures).map(([name, value]) => `${name} ${value}`);
  return `${count} rows; ${amounts.join(", ")}`;
};

/** Tries the newest backup of everyone. Says for each whether it could be restored. */
async function tryAll(secret: Buffer) {
  const newest = await prisma.backup.findMany({
    where: { status: "DONE", removedAt: null, company: { status: "ACTIVE" } },
    select: { id: true, companyId: true, contents: true, company: { select: { name: true } } },
    distinct: ["companyId"],
    orderBy: [{ companyId: "asc" }, { startedAt: "desc" }],
  });
  if (newest.length === 0) print("There is no backup to try yet.");
  for (const { id, companyId, contents, company } of newest) {
    try {
      const expected = contents as unknown as Contents;
      const { contents: found } = await restoreBackup(backupPath(companyId, id), secret, {
        expected,
        trial: true,
      });
      print(`OK      ${company.name}: ${describe(found)}`);
    } catch (error) {
      print(`FAILED  ${company.name}: ${problemOf(error)}, ${String(error)}`);
      process.exitCode = 1;
    }
  }
}

async function restoreFile(secret: Buffer, file: string) {
  const { name, takenAt, contents } = await restoreBackup(resolve(file), secret);
  print(`\n${name} is back as it was at ${takenAt}: ${describe(contents)}`);
  print("\nIt is suspended, so nobody can sign in yet. Next steps, in the platform console:");
  print("  1. Suspend the original company, if it is still there.");
  print("  2. Open this company and activate it.");
  print("  3. In a new database nobody has a password: invite the admin again with the same email.");
  print("  (Without a platform admin: npm run platform-admin:create)");
}

try {
  if (!key) {
    print("BACKUP_KEY is missing in backend/.env. It has to be the one the backup was made with.");
    process.exitCode = 1;
  } else if (isTrial) {
    await tryAll(key);
  } else if (argument) {
    await restoreFile(key, argument);
  } else {
    print("Which file? For example: npm run backup:restore -- backups/<company>/<backup>.naba");
    process.exitCode = 1;
  }
} catch (error) {
  if (!(error instanceof BackupError) && problemOf(error) === "OTHER") throw error;
  print(`\nNothing was restored: ${problemOf(error)}, ${(error as Error).message}`);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}

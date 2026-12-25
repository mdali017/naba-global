/**
 * `npm run test:server` runs the API on a temporary database with made-up users,
 * for browser tests and for trying the app without Supabase. Nothing is kept.
 */
import { randomBytes } from "node:crypto";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SystemRole } from "../config/permissions.js";
import { startTestDatabase } from "./test-database.js";

const database = await startTestDatabase();
process.env.DATABASE_URL = database.url;
process.env.DATABASE_POOL_MAX = "1";
process.env.PORT ??= "4000";
process.env.WEB_ORIGINS ??= "http://localhost:3000";
// Backups can be tried as well. Always the same folder, because nobody cleans up after a program
// that was stopped the hard way.
const backups = join(tmpdir(), `naba-try-backups-${process.env.PORT}`);
rmSync(backups, { recursive: true, force: true });
process.env.BACKUP_DIR = backups;
process.env.BACKUP_KEY = randomBytes(32).toString("hex");

const { createPlatformAdmin, createTestCompany, createTestUser, testPassword } = await import(
  "./fixtures.js"
);
const { company, admin } = await createTestCompany("Demo Company", "admin@example.test");
for (const role of ["accounts", "sales", "factory"] satisfies SystemRole[]) {
  await createTestUser(company.id, role, { email: `${role}@example.test` });
}

await createPlatformAdmin("platform@example.test");
const { addSampleRecords } = await import("./sample-records.js");
await addSampleRecords(company.id, admin.id);

const { createApp } = await import("../app.js");
const { keepAliveTimeout } = await import("../config/env.js");
const { prisma } = await import("../lib/prisma.js");
const server = createApp().listen(Number(process.env.PORT), () => {
  process.stdout.write(
    `Test API on port ${process.env.PORT}. Sign in as admin, accounts, sales, factory or platform ` +
      `@example.test with "${testPassword}".\n`,
  );
});

server.keepAliveTimeout = keepAliveTimeout;

async function stop() {
  server.close();
  server.closeAllConnections();
  await prisma.$disconnect();
  await database.stop();
  rmSync(backups, { recursive: true, force: true });
  process.exit(0);
}

process.on("SIGINT", stop);
process.on("SIGTERM", stop);

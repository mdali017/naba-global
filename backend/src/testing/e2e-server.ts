/**
 * `npm run test:server` runs the API on a temporary database with made-up users,
 * for browser tests and for trying the app without Supabase. Nothing is kept.
 */
import type { SystemRole } from "../config/permissions.js";
import { startTestDatabase } from "./test-database.js";

const database = await startTestDatabase();
process.env.DATABASE_URL = database.url;
process.env.DATABASE_POOL_MAX = "1";
process.env.PORT ??= "4000";
process.env.WEB_ORIGINS ??= "http://localhost:3000";

const { createTestCompany, createTestUser, testPassword } = await import("./fixtures.js");
const { company } = await createTestCompany("Demo Company", "admin@example.test");
for (const role of ["accounts", "sales", "factory"] satisfies SystemRole[]) {
  await createTestUser(company.id, role, { email: `${role}@example.test` });
}

const { createApp } = await import("../app.js");
const { prisma } = await import("../lib/prisma.js");
const server = createApp().listen(Number(process.env.PORT), () => {
  process.stdout.write(
    `Test API on port ${process.env.PORT}. Sign in as admin, accounts, sales or factory ` +
      `@example.test with "${testPassword}".\n`,
  );
});

async function stop() {
  server.close();
  server.closeAllConnections();
  await prisma.$disconnect();
  await database.stop();
  process.exit(0);
}

process.on("SIGINT", stop);
process.on("SIGTERM", stop);

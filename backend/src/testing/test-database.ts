import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createServer } from "node:net";
import { promisify } from "node:util";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { PrismaPg } from "@prisma/adapter-pg";
import { isLocalDatabase } from "../config/database-url.js";
import { PrismaClient } from "../generated/prisma/client.js";

async function findFreePort() {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  await new Promise((resolve) => server.close(resolve));
  if (!address || typeof address === "string") throw new Error("No free port");
  return address.port;
}

const migrate = (url: string) =>
  promisify(execFile)(
    process.execPath,
    ["node_modules/prisma/build/index.js", "migrate", "deploy"],
    { env: { ...process.env, DATABASE_URL: url, DATABASE_CA_CERT: "" } },
  );

/**
 * A new, empty database on a real Postgres, for tests about people who work at the same time. Only
 * on this computer, because tests must never get near the database of the company. What the server
 * has already is left alone.
 */
export async function createDatabase(server: string) {
  if (!isLocalDatabase(server)) throw new Error("TEST_DATABASE_URL has to be on this computer");
  const name = `naba_test_${randomUUID().slice(0, 8)}`;
  const url = new URL(server);
  url.pathname = `/${name}`;
  const admin = new PrismaClient({ adapter: new PrismaPg({ connectionString: server }) });
  const stop = async () => {
    await admin.$executeRawUnsafe(`DROP DATABASE ${name} WITH (FORCE)`);
    await admin.$disconnect();
  };
  await admin.$executeRawUnsafe(`CREATE DATABASE ${name}`);
  try {
    await migrate(url.href);
  } catch (error) {
    await stop();
    throw error;
  }
  return { url: url.href, stop };
}

/**
 * Starts an empty in-memory Postgres and applies every migration to it.
 *
 * Set DATABASE_POOL_MAX=1 for the app that uses it: this in-memory server mixes up the answers
 * of connections used at the same time. So these tests cannot prove that row locks work.
 */
export async function startTestDatabase() {
  const db = await PGlite.create();
  // Not UTC, so that the tests notice when the app forgets to ask for it.
  await db.exec("SET TIME ZONE 'Asia/Dhaka'");
  const port = await findFreePort();
  // The second place is only for reconnecting while the old connection is still closing.
  const server = new PGLiteSocketServer({ db, port, host: "127.0.0.1", maxConnections: 2 });
  await server.start();

  const url = `postgresql://postgres:test@127.0.0.1:${port}/postgres`;
  const stop = async () => {
    await server.stop();
    await db.close();
  };

  try {
    await migrate(url);
  } catch (error) {
    await stop();
    throw error;
  }

  return { url, stop, db };
}

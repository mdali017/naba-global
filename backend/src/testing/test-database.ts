import { execFile } from "node:child_process";
import { createServer } from "node:net";
import { promisify } from "node:util";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

async function findFreePort() {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  await new Promise((resolve) => server.close(resolve));
  if (!address || typeof address === "string") throw new Error("No free port");
  return address.port;
}

/**
 * Starts an empty in-memory Postgres and applies every migration to it.
 *
 * Set DATABASE_POOL_MAX=1 for the app that uses it: this in-memory server mixes up the answers
 * of connections used at the same time. So these tests cannot prove that row locks work.
 */
export async function startTestDatabase() {
  const db = await PGlite.create();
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
    await promisify(execFile)(
      process.execPath,
      ["node_modules/prisma/build/index.js", "migrate", "deploy"],
      { env: { ...process.env, DATABASE_URL: url, DATABASE_CA_CERT: "" } },
    );
  } catch (error) {
    await stop();
    throw error;
  }

  return { url, stop };
}

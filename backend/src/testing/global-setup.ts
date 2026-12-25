import type { TestProject } from "vitest/node";
import { createDatabase, startTestDatabase } from "./test-database.js";

declare module "vitest" {
  interface ProvidedContext {
    databaseUrl: string;
    /** More than one only on a real Postgres. */
    connections: number;
  }
}

/**
 * The tests run on a temporary database in memory. With the address of a Postgres on this computer
 * in TEST_DATABASE_URL they run on a new database there, where many can work at the same time.
 */
export default async function setup(project: TestProject) {
  const server = process.env.TEST_DATABASE_URL;
  const database = server ? await createDatabase(server) : await startTestDatabase();
  project.provide("databaseUrl", database.url);
  project.provide("connections", server ? 10 : 1);
  return database.stop;
}

import { inject } from "vitest";

// Runs before any test imports the app, so tests can only ever reach the temporary database.
process.env.DATABASE_URL = inject("databaseUrl");
process.env.DATABASE_POOL_MAX = "1";

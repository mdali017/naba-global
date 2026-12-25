import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inject } from "vitest";

// Runs before any test imports the app, so tests can only ever reach the temporary database.
process.env.DATABASE_URL = inject("databaseUrl");
process.env.DATABASE_POOL_MAX = String(inject("connections"));
process.env.BACKUP_KEY = randomBytes(32).toString("hex");
// Only made when a test makes a backup, and removed by that test.
process.env.BACKUP_DIR = join(tmpdir(), `naba-test-backups-${process.pid}-${Date.now()}`);
